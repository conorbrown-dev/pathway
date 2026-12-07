// Deletes old images from one Vercel project's Container Registry (the broker's or the API's), so
// its repositories stay under the plan's image cap (50 per repository on Hobby).
//
// Why: every Vercel deploy of the broker or the API (each push to any branch) pushes its container to the
// `dockerfile` repository and never removes it. Once that repository holds 50 images, Vercel
// refuses the next push and the deploy fails with "repository has reached the maximum allowed
// number of images". The sandbox image repositories (dotnet, rust, node, tools) grow the same
// way, more slowly, each time the Sandbox images workflow publishes.
//
// Runs from .github/workflows/sandbox-images.yml. It authenticates the same way
// vercel/vcr-action does: it exchanges the job's GitHub OIDC token for a short-lived Vercel token
// under the team's VCR OIDC policy, and revokes that token when it is done. No secret is stored.
//
// Environment:
//   VERCEL_TEAM_ID     team_... (required)
//   VERCEL_PROJECT     project id or slug that owns the repositories (default pathway-broker)
//   VCR_REPOSITORIES   comma-separated repository names (default dockerfile,dotnet,rust,node,tools)
//   VCR_KEEP           newest images to keep per repository (default 15)
//   DRY_RUN            "true" to list what would be deleted without deleting anything
//
// Outside GitHub Actions, VERCEL_TOKEN can stand in for the OIDC exchange.

const VERCEL_API = process.env.VERCEL_API_ORIGIN || 'https://api.vercel.com'
// Vercel's Container Registry OIDC client, as used by vercel/vcr-action.
const VCR_CLIENT_ID = 'cl_inrfNy8noLlhRrGbPEm0z47woXNcJVZ0'
const HOUR_MS = 60 * 60 * 1000

/**
 * Chooses which images to delete from one repository. Pure, so it can be unit tested.
 *
 * Keeps the `keep` newest images, plus anything tagged `latest` (the broker's Sandbox.create()
 * resolves the sandbox images by that tag). Everything else older than the oldest kept image by
 * at least an hour is deleted, oldest first. The hour of slack protects the per-platform images
 * that belong to a kept multi-platform index, which are pushed seconds before it and are untagged.
 */
export function planDeletions(images, { keep = 15, slackMs = HOUR_MS } = {}) {
  if (!Number.isInteger(keep) || keep < 1) throw new Error('keep must be a whole number of at least 1.')
  const sorted = [...images].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  const kept = sorted.slice(0, keep)
  if (kept.length === sorted.length) return []
  const cutoff = Date.parse(kept[kept.length - 1].createdAt) - slackMs
  return sorted
    .slice(keep)
    .filter((image) => !(image.tags ?? []).includes('latest'))
    .filter((image) => Date.parse(image.createdAt) < cutoff)
    .reverse()
}

async function githubOidcToken() {
  const url = process.env.ACTIONS_ID_TOKEN_REQUEST_URL
  const token = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN
  if (!url || !token) throw new Error('No GitHub OIDC token available. The job needs "permissions: id-token: write".')
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
  if (!response.ok) throw new Error(`Requesting the GitHub OIDC token failed (HTTP ${response.status}).`)
  const { value } = await response.json()
  return value
}

async function vercelToken(team) {
  if (process.env.VERCEL_TOKEN) return { token: process.env.VERCEL_TOKEN, revoke: false }
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
    client_id: VCR_CLIENT_ID,
    subject_token_type: 'urn:ietf:params:oauth:token-type:id_token',
    requested_token_type: 'urn:ietf:params:oauth:token-type:access_token',
    team_id_or_slug: team,
    subject_token: await githubOidcToken(),
  })
  const response = await fetch(`${VERCEL_API}/login/oauth/token`, { method: 'POST', body })
  if (!response.ok) {
    throw new Error(
      `Token exchange with Vercel failed (HTTP ${response.status}): ${await response.text()}. ` +
        'Check that the team has a VCR OIDC policy that matches this repository and workflow.',
    )
  }
  const { access_token: token } = await response.json()
  if (!token) throw new Error('Token exchange with Vercel returned no access token.')
  console.log(`::add-mask::${token}`)
  return { token, revoke: true }
}

async function revokeToken(token) {
  const body = new URLSearchParams({ client_id: VCR_CLIENT_ID, token, token_type_hint: 'access_token' })
  const response = await fetch(`${VERCEL_API}/login/oauth/token/revoke`, { method: 'POST', body }).catch(() => null)
  if (!response?.ok) console.log('::warning::Could not revoke the Vercel token; it expires on its own.')
}

function scopedUrl(path, { team, project }, params = {}) {
  const url = new URL(path, VERCEL_API)
  url.searchParams.set('projectId', project)
  url.searchParams.set(team.startsWith('team_') ? 'teamId' : 'slug', team)
  for (const [key, value] of Object.entries(params)) if (value !== undefined) url.searchParams.set(key, value)
  return url
}

async function listImages(repository, scope, token) {
  const images = []
  let cursor
  do {
    const url = scopedUrl(`/v1/vcr/repository/${encodeURIComponent(repository)}/images`, scope, { limit: '100', cursor })
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } })
    if (response.status === 404) return null
    if (!response.ok) throw new Error(`Listing ${repository} failed (HTTP ${response.status}): ${await response.text()}`)
    const page = await response.json()
    images.push(...(page.images ?? []))
    cursor = page.nextCursor || undefined
  } while (cursor)
  return images
}

async function deleteImage(repository, image, scope, token) {
  const url = scopedUrl(
    `/v1/vcr/repository/${encodeURIComponent(repository)}/images/${encodeURIComponent(image.id)}`,
    scope,
  )
  const response = await fetch(url, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
  if (response.ok || response.status === 404) return
  const detail = await response.text()
  if (response.status === 401 || response.status === 403) {
    throw new Error(
      `Vercel refused to delete from ${repository} (HTTP ${response.status}): ${detail}. ` +
        'The OIDC policy needs read-write Container Registry access to this project.',
    )
  }
  throw new Error(`Deleting ${repository} image ${image.id} failed (HTTP ${response.status}): ${detail}`)
}

async function main() {
  const team = process.env.VERCEL_TEAM_ID
  if (!team) throw new Error('VERCEL_TEAM_ID is required.')
  const scope = { team, project: process.env.VERCEL_PROJECT || 'pathway-broker' }
  const repositories = (process.env.VCR_REPOSITORIES || 'dockerfile,dotnet,rust,node,tools')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean)
  const keep = Number(process.env.VCR_KEEP || '15')
  const dryRun = process.env.DRY_RUN === 'true'

  const { token, revoke } = await vercelToken(team)
  try {
    const missing = []
    for (const repository of repositories) {
      const images = await listImages(repository, scope, token)
      if (images === null) {
        // Vercel answers 404 both for a repository that doesn't exist yet and for one this token
        // can't see, so one missing repository is only a warning.
        console.log(`::warning::${repository}: not found in ${scope.project}, skipped.`)
        missing.push(repository)
        continue
      }
      const doomed = planDeletions(images, { keep })
      console.log(`${repository}: ${images.length} images, ${doomed.length} to delete${dryRun ? ' (dry run)' : ''}.`)
      for (const image of doomed) {
        const label = `${image.id} ${image.manifestDigest?.slice(0, 19) ?? ''} ${image.createdAt} [${(image.tags ?? []).join(', ') || 'untagged'}]`
        if (dryRun) {
          console.log(`  would delete ${label}`)
          continue
        }
        await deleteImage(repository, image, scope, token)
        console.log(`  deleted ${label}`)
      }
      if (process.env.GITHUB_STEP_SUMMARY && !dryRun && doomed.length) {
        const { appendFileSync } = await import('node:fs')
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- \`${repository}\`: deleted ${doomed.length} of ${images.length} images\n`)
      }
    }
    if (missing.length === repositories.length) {
      // Every deploy pushes to at least one of these, so finding none means the token can't see the
      // project. Fail, so the run goes red instead of quietly deleting nothing while the cap fills.
      throw new Error(
        `None of ${repositories.join(', ')} could be found in ${scope.project}. ` +
          'The OIDC policy probably doesn\'t grant Container Registry access to this project.',
      )
    }
  } finally {
    if (revoke) await revokeToken(token)
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    console.log(`::error::${error.message}`)
    process.exit(1)
  })
}
