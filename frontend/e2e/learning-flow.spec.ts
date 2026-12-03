import { expect, test } from '@playwright/test'

const apiBaseUrl = process.env.PLAYWRIGHT_API_BASE_URL ?? 'http://127.0.0.1:5100'

test('serves the current C#/.NET curriculum API', async ({ request }) => {
  const health = await request.get(`${apiBaseUrl}/health`)
  await expect(health).toBeOK()
  await expect(health.json()).resolves.toMatchObject({ status: 'ok', courseVersion: 'C# 14 / .NET 10' })

  const course = await request.get(`${apiBaseUrl}/api/courses/csharp-dotnet`)
  await expect(course).toBeOK()
  const body = await course.json()
  expect(body.languageVersion).toBe('C# 14')
  expect(body.frameworkVersion).toBe('.NET 10')
  const lessons = body.modules.flatMap((module: { lessons: { slug: string; order: number }[] }) => module.lessons)
  // Invariants rather than a lesson count, so adding lessons does not require editing this test.
  expect(lessons.map((lesson: { order: number }) => lesson.order)).toEqual(lessons.map((_: unknown, index: number) => index + 1))
  const slugs = lessons.map((lesson: { slug: string }) => lesson.slug)
  expect(slugs).toEqual(expect.arrayContaining(['foundations-data-types', 'objects-purpose', 'modern-csharp-records', 'reliability-http-clients', 'arch-dependency-direction', 'ddd-aggregates-values', 'architecture-testing-capstone', 'staff-leadership-leverage']))
  // Architecture and DDD build on the language and API material and precede staff practice.
  expect(slugs.indexOf('web-api-contracts')).toBeLessThan(slugs.indexOf('arch-dependency-direction'))
  expect(slugs.indexOf('architecture-testing-capstone')).toBeLessThan(slugs.indexOf('staff-architecture-decisions'))
  expect(lessons[0]).toMatchObject({ slug: 'foundations-how-code-works', order: 1 })
  expect(lessons.at(-1)).toMatchObject({ slug: 'staff-leadership-leverage', order: lessons.length })
})

test('serves the Python Web curriculum and its framework-choice lesson', async ({ request }) => {
  const course = await request.get(`${apiBaseUrl}/api/courses/python-web`)
  await expect(course).toBeOK()
  const body = await course.json()
  expect(body.languageVersion).toBe('Python 3.14')
  expect(body.frameworkVersion).toContain('FastAPI')
  const lessons = body.modules.flatMap((module: { lessons: { slug: string; order: number }[] }) => module.lessons)
  expect(lessons).toHaveLength(32)
  expect(lessons.map((lesson: { slug: string }) => lesson.slug)).toEqual(expect.arrayContaining(['python-framework-choice', 'python-project-foundations', 'python-system-design', 'python-staff-architecture']))
  expect(lessons.map((lesson: { order: number }) => lesson.order)).toEqual([...Array(32)].map((_, index) => index + 1))
  expect(lessons.map((lesson: { slug: string }) => lesson.slug)).toEqual(expect.arrayContaining(['python-testing-pytest', 'python-http-clients']))
  expect(lessons.findIndex((lesson: { slug: string }) => lesson.slug === 'python-http-clients')).toBe(lessons.findIndex((lesson: { slug: string }) => lesson.slug === 'python-testing-pytest') + 1)
  expect(lessons[0]).toMatchObject({ slug: 'python-values', order: 1 })
  expect(lessons.sort((a: { order: number }, b: { order: number }) => a.order - b.order).at(-1)).toMatchObject({ slug: 'python-staff-architecture', order: 32 })

  const frameworkChoice = await request.get(`${apiBaseUrl}/api/lessons/python-framework-choice`)
  await expect(frameworkChoice).toBeOK()
  await expect(frameworkChoice.json()).resolves.toMatchObject({
    title: 'Choose a Python web framework',
    version: { language: 'Python 3.14' },
  })
})

test('serves Computing Foundations separately from language tracks', async ({ request }) => {
  const course = await request.get(`${apiBaseUrl}/api/courses/computing-foundations`)
  await expect(course).toBeOK()
  const body = await course.json()
  expect(body.languageId).toBe('computing')
  const lessons = body.modules.flatMap((module: { lessons: { slug: string; order: number }[] }) => module.lessons)
  expect(lessons).toHaveLength(4)
  expect(lessons[0]).toMatchObject({ slug: 'computing-machine-model', order: 1 })
  expect(lessons.at(-1)).toMatchObject({ slug: 'computing-os-shell', order: 4 })
})

test('serves the Claude Hooks presentation course without a quiz exercise', async ({ request }) => {
  const course = await request.get(`${apiBaseUrl}/api/courses/claude-engineering`)
  await expect(course).toBeOK()
  const body = await course.json()
  expect(body.languageId).toBe('claude')
  expect(body.languageVersion).toBe('Claude Code')
  const lessons = body.modules.flatMap((module: { lessons: { slug: string; order: number }[] }) => module.lessons)
  expect(lessons).toHaveLength(9)
  expect(lessons[0]).toMatchObject({ slug: 'claude-hooks-mental-model', order: 1 })
  expect(lessons.at(-1)).toMatchObject({ slug: 'claude-hooks-security', order: 9 })

  const firstLesson = await request.get(`${apiBaseUrl}/api/lessons/claude-hooks-mental-model`)
  await expect(firstLesson).toBeOK()
  await expect(firstLesson.json()).resolves.toMatchObject({
    title: 'Hooks are lifecycle middleware',
    exercise: { kind: 'Presentation' },
    version: { language: 'Claude Code', framework: 'Hooks' },
  })
})

test('accepts anonymous activity events and protects aggregate analytics', async ({ request }) => {
  const activity = await request.post(`${apiBaseUrl}/api/activity`, {
    headers: { 'X-Learner-Id': 'test-analytics-guest' },
    data: {
      eventType: 'lesson_view',
      sessionId: 'test-session',
      courseId: 'claude-engineering',
      lessonSlug: 'claude-hooks-pretooluse',
      workspace: 'learn',
      detail: null,
    },
  })
  expect([204, 503]).toContain(activity.status())

  const summary = await request.get(`${apiBaseUrl}/api/admin/analytics`)
  expect(summary.status()).toBe(401)
})

test('serves learning-experience templates, checkpoints, and guarded coaching', async ({ request }) => {
  test.skip(Boolean(process.env.PLAYWRIGHT_BASE_URL), 'Experience endpoints require a production test identity.')
  const templates = await request.get(`${apiBaseUrl}/api/experience/projects/templates`)
  await expect(templates).toBeOK()
  await expect(templates.json()).resolves.toEqual(expect.arrayContaining([expect.objectContaining({ id: 'python-learning-api', files: expect.any(Array) })]))

  const assessment = await request.get(`${apiBaseUrl}/api/experience/assessments/python-web/python-foundations`)
  await expect(assessment).toBeOK()
  const assessmentBody = await assessment.json()
  expect(assessmentBody.questions).toHaveLength(3)
  expect(assessmentBody.questions.every((question: { correctAnswer: unknown }) => question.correctAnswer === null)).toBe(true)
  const assessmentResult = await request.post(`${apiBaseUrl}/api/experience/assessments/python-web/python-foundations`, { data: { answers: { values: 'list', contract: 'Printed output only', boundary: 'Never' } } })
  await expect(assessmentResult).toBeOK()
  await expect(assessmentResult.json()).resolves.toMatchObject({ passed: false, recommendedReviewLessonSlugs: expect.arrayContaining(['python-control-flow-collections']) })

  const coach = await request.post(`${apiBaseUrl}/api/experience/coach`, { data: { lessonSlug: 'python-functions', message: 'Give me the answer' } })
  await expect(coach).toBeOK()
  await expect(coach.json()).resolves.toMatchObject({ guidance: expect.stringContaining('won’t provide a copy-paste solution'), guardrails: expect.any(Array) })
})

test('deep-links every published course and representative lessons', async ({ page, request }) => {
  test.setTimeout(120_000) // Traverses all published courses; grows as curriculum expands.
  const catalogResponse = await request.get(`${apiBaseUrl}/api/courses`)
  await expect(catalogResponse).toBeOK()
  const catalog = await catalogResponse.json() as { id: string; available: boolean }[]
  const courseIds = catalog.filter(course => course.available).map(course => course.id)

  await page.addInitScript(() => localStorage.setItem('pathway-onboarding-complete', 'true'))

  for (const courseId of courseIds) {
    const courseResponse = await request.get(`${apiBaseUrl}/api/courses/${courseId}`)
    await expect(courseResponse).toBeOK()
    const course = await courseResponse.json() as { modules: { lessons: { slug: string; title: string; order: number }[] }[] }
    const lessons = course.modules.flatMap(module => module.lessons).sort((a, b) => a.order - b.order)
    expect(lessons.length).toBeGreaterThan(0)

    const representative = [...new Map([
      lessons[0],
      lessons[Math.floor(lessons.length / 2)],
      lessons.at(-1)!,
    ].map(lesson => [lesson.slug, lesson])).values()]

    for (const lesson of representative) {
      const expectedPath = `/courses/${courseId}/lessons/${lesson.slug}`
      await page.goto(expectedPath)
      await expect.poll(() => new URL(page.url()).pathname).toBe(expectedPath)
      await expect(page.getByRole('heading', { name: lesson.title, level: 1 })).toBeVisible()
      await page.reload()
      await expect.poll(() => new URL(page.url()).pathname).toBe(expectedPath)
      await expect(page.getByRole('heading', { name: lesson.title, level: 1 })).toBeVisible()
    }
  }
})

test('course-only deep links resolve to the next incomplete lesson', async ({ page }) => {
  await page.route('**/api/progress', route => route.fulfill({ status: 401 }))
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-learner-id', 'deep-link-next-guest')
    localStorage.setItem('pathway-completed-lessons:guest:deep-link-next-guest', JSON.stringify([
      'react-lite-vite-bootstrap',
      'react-lite-router-tailwind',
    ]))
  })

  await page.goto('/courses/react-lite')
  await expect.poll(() => new URL(page.url()).pathname).toBe('/courses/react-lite/lessons/react-lite-devtools-project-files')
  await expect(page.getByRole('heading', { name: 'Use browser DevTools and read the project', level: 1 })).toBeVisible()
})

test('lesson navigation updates history and browser back/forward restores lessons', async ({ page }) => {
  await page.route('**/api/progress', route => route.fulfill({ status: 401 }))
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-learner-id', 'history-deep-link-guest')
    localStorage.setItem('pathway-completed-lessons:guest:history-deep-link-guest', JSON.stringify([
      'foundations-how-code-works',
    ]))
  })

  await page.goto('/courses/csharp-dotnet/lessons/foundations-how-code-works')
  await expect(page.getByRole('heading', { name: 'How code works', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: 'Values and variables' }).click()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/courses/csharp-dotnet/lessons/foundations-values')
  await expect(page.getByRole('heading', { name: 'Values and variables', level: 1 })).toBeVisible()

  await page.goBack()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/courses/csharp-dotnet/lessons/foundations-how-code-works')
  await expect(page.getByRole('heading', { name: 'How code works', level: 1 })).toBeVisible()

  await page.goForward()
  await expect.poll(() => new URL(page.url()).pathname).toBe('/courses/csharp-dotnet/lessons/foundations-values')
  await expect(page.getByRole('heading', { name: 'Values and variables', level: 1 })).toBeVisible()
})

test('syntax-highlights displayed code and CLI examples across every course family', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
  })

  const highlightedCases = [
    ['git-cli', 'git-init-status', 'shell'],
    ['sqlite', 'sqlite-select-filter-sort', 'sql'],
    ['sqlite', 'sqlite-cli-db-browser', 'shell'],
    ['linux-cli-bash-vim', 'linux-pipes-redirection', 'shell'],
    ['linux-cli-bash-vim', 'bash-safe-scripting', 'shell'],
    ['react-lite', 'react-lite-vite-bootstrap', 'shell'],
    ['react-lite', 'react-lite-jsx-rendering', 'typescript'],
    ['react-enterprise', 'react-use-state', 'typescript'],
    ['web-development-basics', 'web-basics-html', 'html'],
    ['web-development-basics', 'web-basics-css-box-layout', 'css'],
    ['web-development-basics', 'web-basics-javascript', 'javascript'],
    ['web-development-basics', 'web-basics-typescript', 'typescript'],
    ['csharp-dotnet', 'foundations-methods', 'csharp'],
    ['python-web', 'python-data-models', 'python'],
    ['rust-systems', 'rust-hello-functions', 'rust'],
    ['claude-engineering', 'claude-hooks-anatomy', 'json'],
  ] as const

  for (const [courseId, lessonSlug, language] of highlightedCases) {
    await page.goto(`/courses/${courseId}/lessons/${lessonSlug}`)
    const snippet = page.locator(`pre[data-syntax-language="${language}"]`).first()
    await expect(snippet).toBeVisible()
    await expect(snippet).toHaveAttribute('data-syntax-highlighted', 'true', { timeout: 15_000 })
    await expect(snippet.locator('span[class*="mtk"]').first()).toBeVisible()
  }

  for (const [courseId, lessonSlug] of [
    ['computing-foundations', 'computing-machine-model'],
    ['electrical-engineering-foundations', 'ee-ohms-law'],
    ['linux-cli-bash-vim', 'vim-modes-save-quit'],
  ] as const) {
    await page.goto(`/courses/${courseId}/lessons/${lessonSlug}`)
    const snippet = page.locator('pre[data-syntax-language="plaintext"]').first()
    await expect(snippet).toBeVisible()
    await expect(snippet).toHaveAttribute('data-syntax-highlighted', 'plain')
  }
})

test('renders lesson-body headings, lists, and fenced code instead of raw Markdown', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pathway-onboarding-complete', 'true'))
  await page.goto('/courses/rust-systems/lessons/rust-toolchain-cargo')
  const body = page.locator('.lesson-body')
  await expect(body.getByRole('heading', { level: 3, name: 'What is Rust?' })).toBeVisible()
  // Markdown markers are formatting, never visible text.
  await expect(body).not.toContainText('## ')
  await expect(body).not.toContainText('```')
  // Fenced blocks keep their language and are highlighted like the lesson example.
  const fenced = body.locator('pre[data-syntax-language="rust"]').first()
  await expect(fenced).toBeVisible()
  await expect(fenced).toHaveAttribute('data-syntax-highlighted', 'true', { timeout: 15_000 })
  await expect(body.locator('pre[data-syntax-language="shell"]').first()).toBeVisible()
})

test('loads the first lesson for a guest learner', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pathway-onboarding-complete', 'true'))
  await page.goto('/courses/csharp-dotnet')
  await expect(page).toHaveTitle('Pathway — Learn C#')

  await expect(page.getByRole('heading', { name: 'How code works' })).toBeVisible()
  await expect(page.getByText('What does this line do?')).toBeVisible()
  await page.getByRole('button', { name: /Prints a message to the console/i }).click()
  await expect(page.getByRole('button', { name: /Check answer/i })).toBeVisible()
})

test('onboarding selects a track and enters the guest learning experience', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByText('CHOOSE YOUR FIRST TRACK')).toBeVisible()
  await page.getByRole('button', { name: /Python Web: zero to staff/i }).click()
  await expect(page.getByText('Selected: Python Web: zero to staff')).toBeVisible()
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  await expect(page.getByRole('heading', { name: 'Values and variables' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('pathway-course-id'))).toBe('python-web')
})

test('onboarding selects Electrical Engineering Foundations for a guest', async ({ page }) => {
  await page.goto('/')

  await page.getByRole('button', { name: /Electrical Engineering Foundations/i }).click()
  await expect(page.getByText('Selected: Electrical Engineering Foundations')).toBeVisible()
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  await expect(page).toHaveTitle('Pathway — Electrical Engineering')
  await expect(page.getByRole('heading', { name: 'Charge, voltage, and current', level: 1 })).toBeVisible()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('pathway-course-id'))).toBe('electrical-engineering-foundations')
})

test('renders numeric EE exercises, accepts tolerance, unlocks the next lesson, and adds review', async ({ page }) => {
  await page.route('**/api/progress', route => route.fulfill({ status: 401 }))
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-course-id', 'electrical-engineering-foundations')
    localStorage.setItem('pathway-learner-id', 'ee-numeric-ui-guest')
    localStorage.setItem('pathway-completed-lessons:guest:ee-numeric-ui-guest', JSON.stringify([
      'ee-charge-voltage-current',
      'ee-physical-quantities-lab',
      'ee-resistance-circuits',
      'ee-dc-vs-ac-motion',
    ]))
  })
  await page.goto('/courses/electrical-engineering-foundations/lessons/ee-charge-voltage-current')

  await page.getByRole('button', { name: 'Ohm\'s law: V = IR' }).click()
  await expect(page.getByText('A 12 V source is connected across a 330 Ω resistor. What current flows?')).toBeVisible()
  await page.getByLabel('Numeric answer').fill('36.4')
  await expect(page.getByLabel('Unit', { exact: true })).toHaveValue('mA')
  await page.getByRole('button', { name: /Check answer/i }).click()

  await expect(page.getByText('Correct', { exact: true })).toBeVisible()
  await expect(page.getByRole('main').getByText('Correct. Your calculation is within the accepted engineering tolerance.')).toBeVisible()
  await expect(page.getByText('Worked solution')).toBeVisible()
  await expect(page.getByText('I = 12 V / 330 Ω')).toBeVisible()
  await expect(page.getByRole('button', { name: /Next lesson/i })).toBeVisible()

  await page.getByRole('button', { name: 'Practice' }).click()
  await expect(page.getByText("Ohm's law: V = IR")).toBeVisible()
})

test('runs an interactive EE circuit measurement lab and unlocks progression', async ({ page }) => {
  await page.route('**/api/progress', route => route.fulfill({ status: 401 }))
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-course-id', 'electrical-engineering-foundations')
    localStorage.setItem('pathway-learner-id', 'ee-circuit-ui-guest')
    localStorage.setItem('pathway-completed-lessons:guest:ee-circuit-ui-guest', JSON.stringify([
      'ee-charge-voltage-current',
      'ee-physical-quantities-lab',
      'ee-resistance-circuits',
      'ee-dc-vs-ac-motion',
      'ee-ohms-law',
      'ee-adapter-current-capacity',
      'ee-unit-conversion',
      'ee-series-parallel',
      'ee-resistors-real-designs',
    ]))
  })
  await page.goto('/courses/electrical-engineering-foundations/lessons/ee-charge-voltage-current')

  await page.getByRole('button', { name: 'Voltage and current division' }).click()
  await expect(page.getByText('VIRTUAL MULTIMETER')).toBeVisible()
  await page.getByRole('button', { name: 'V DC', exact: true }).click()
  await page.getByLabel('Circuit node MID').click()
  await page.getByLabel('Circuit node 0 V').click()
  await expect(page.getByLabel('Meter reading')).toHaveText('5.000 V')

  await page.getByRole('button', { name: /Check answer/i }).click()
  await expect(page.getByText('Correct', { exact: true })).toBeVisible()
  await expect(page.getByRole('main').getByText('Correct. Your meter setup and interpretation match the circuit.')).toBeVisible()
  await expect(page.getByText('With equal series resistors, the midpoint is half the source voltage')).toBeVisible()
  await expect(page.getByRole('button', { name: /Next lesson/i })).toBeVisible()
})

test('completes the EE troubleshooting capstone with a measurement and diagnosis', async ({ page }) => {
  await page.route('**/api/progress', route => route.fulfill({ status: 401 }))
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-course-id', 'electrical-engineering-foundations')
    localStorage.setItem('pathway-learner-id', 'ee-capstone-ui-guest')
    localStorage.setItem('pathway-completed-lessons:guest:ee-capstone-ui-guest', JSON.stringify([
      'ee-charge-voltage-current',
      'ee-physical-quantities-lab',
      'ee-dc-vs-ac-motion',
      'ee-adapter-current-capacity',
      'ee-resistors-real-designs',
      'ee-breadboard-led-project',
      'ee-meter-component-identification',
      'ee-foundations-module-assessment',
      'ee-capacitor-use-cases',
      'ee-switch-debounce-cap-project',
      'ee-diode-circuit-applications',
      'ee-component-selection-project',
      'ee-two-wire-encoded-buttons',
      'ee-resistance-circuits',
      'ee-ohms-law',
      'ee-unit-conversion',
      'ee-series-parallel',
      'ee-voltage-divider',
      'ee-power-energy',
      'ee-kirchhoff',
      'ee-schematics',
      'ee-multimeter',
      'ee-capacitors-rc',
      'ee-inductors',
      'ee-ac-fundamentals',
      'ee-semiconductors',
      'ee-digital-electrical',
    ]))
  })
  await page.goto('/courses/electrical-engineering-foundations/lessons/ee-charge-voltage-current')

  await page.getByRole('button', { name: 'Datasheets, tolerances, and systematic debugging' }).click()
  await expect(page.getByText('Troubleshooting capstone')).toBeVisible()
  await page.getByRole('button', { name: 'V DC', exact: true }).click()
  await page.getByLabel('Circuit node LED A').click()
  await page.getByLabel('Circuit node 0 V').click()
  await expect(page.getByLabel('Meter reading')).toHaveText('5.000 V')
  await page.getByRole('button', { name: /D1 is open/i }).click()
  await page.getByRole('button', { name: /Check answer/i }).click()

  await expect(page.getByText('Correct', { exact: true })).toBeVisible()
  await expect(page.getByText('A healthy supply is present and the LED anode remains at 5 V')).toBeVisible()
  await expect(page.getByRole('button', { name: /Next lesson/i })).toBeVisible()
})

test('onboarding selects the Rust systems track', async ({ page }) => {
  await page.goto('/')

  await page.getByRole('button', { name: /Rust Systems: zero to staff/i }).click()
  await expect(page.getByText('Selected: Rust Systems: zero to staff')).toBeVisible()
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  await expect(page).toHaveTitle('Pathway — Learn Rust')
  await expect(page.getByRole('heading', { name: 'Why Rust? Strengths, trade-offs, installation, and first project', level: 1 })).toBeVisible()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('pathway-course-id'))).toBe('rust-systems')
})

test('checks an answer, persists progress, unlocks the next lesson, and supports review', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pathway-onboarding-complete', 'true'))
  await page.goto('/courses/csharp-dotnet')

  await page.getByRole('button', { name: /Prints a message to the console/i }).click()
  await page.getByRole('button', { name: /Check answer/i }).click()
  await expect(page.getByRole('main').getByText('That’s right. You’ve got the idea.')).toBeVisible()
  await expect(page.getByRole('button', { name: /Next lesson/i })).toBeVisible()
  await page.getByRole('button', { name: /Next lesson/i }).click()
  await expect(page.getByRole('heading', { name: 'Values and variables' })).toBeVisible()

  await page.getByRole('button', { name: 'Practice' }).click()
  await expect(page.getByText('How code works')).toBeVisible()
  await page.getByRole('button', { name: /Practice again/i }).click()
  await expect(page.getByRole('heading', { name: 'How code works' })).toBeVisible()
})

test('validates a code exercise and supports reset and worked-example review', async ({ page }) => {
  await page.route('**/api/progress', route => route.fulfill({ status: 401 }))
  await page.route('**/api/submissions/validate', route => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ passed: true, passingTests: 2, totalTests: 2, feedback: 'All tests passed. Your solution meets this lesson’s checks.', nextLessonSlug: 'modern-csharp-records', codeReview: { summary: '1 focused suggestion found. These are advisory and do not change your test result.', suggestions: ['Prefer interpolated strings (`$"..."`) to `string.Format` when formatting a small, readable message.'] } }),
  }))
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-learner-id', 'code-exercise-guest')
    localStorage.setItem('pathway-completed-lessons:guest:code-exercise-guest', JSON.stringify(['foundations-how-code-works', 'foundations-values', 'foundations-data-types', 'foundations-operators']))
  })
  await page.goto('/courses/csharp-dotnet/lessons/foundations-how-code-works')

  await page.getByRole('button', { name: 'Making decisions' }).click()
  const editor = page.locator('.monaco-editor .view-lines')
  const editorInput = page.locator('.monaco-editor textarea')
  await editor.scrollIntoViewIfNeeded()
  await editorInput.click({ force: true })
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.insertText('int age = 16;\nif (age >= 13)\n{\n    Console.WriteLine("You can watch!");\n}')
  await expect(editor).toContainText('You can watch!')
  await page.getByRole('button', { name: /Run tests/i }).click()
  await expect(page.getByRole('main').getByText('All tests passed. Your solution meets this lesson’s checks.')).toBeVisible()
  await page.getByText('Code review suggestions').click()
  await expect(page.getByText('Prefer interpolated strings')).toBeVisible()
  await page.getByText('Review the worked example').click()
  await expect(page.getByText('This example demonstrates the same concept.')).toBeVisible()
  await page.getByTitle('Reset').click()
  await expect(editor).toContainText('int age = 16;')
})

test('a Rust exercise shows progress while it runs, and its editor completes Rust, resizes and goes full screen', async ({ page }) => {
  let release = () => {}
  const released = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/submissions/validate', async route => {
    await released
    await route.fulfill({ json: {
      passed: false,
      passingTests: 3,
      totalTests: 4,
      feedback: '3 of 4 checks passed. Fix `midpoint` first.',
      nextLessonSlug: null,
      checks: [
        { name: 'midpoint', passed: false, line: 6, details: ['`midpoint(1, 2)` returned `1`, but it should be `1.5`.'], passingChecks: 0, totalChecks: 1 },
        { name: 'add_points', passed: true, line: 2, details: [], passingChecks: 3, totalChecks: 3 },
      ],
    } })
  })
  await page.addInitScript(() => localStorage.setItem('pathway-onboarding-complete', 'true'))
  await page.goto('/courses/rust-systems/lessons/rust-bindings-types')

  const exercise = page.locator('section').filter({ hasText: 'YOUR TURN' }).last()
  const editor = exercise.locator('.monaco-editor')
  await expect(editor).toBeVisible()
  await exercise.locator('.monaco-editor textarea').click({ force: true })
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.insertText('/// Adds two scores.\nfn add_points(total: u32, points: u32) -> u32 {\n    total + points\n}\n\nfn main() {\n    let sum = ')
  // Completions come from the learner's own file, with its signature and doc comment.
  await page.keyboard.type('add_p')
  await expect(page.locator('.suggest-widget')).toContainText('add_points')
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: /Run tests/i }).click()
  await expect(page.getByRole('button', { name: /Running tests/i })).toBeDisabled()
  await expect(page.getByRole('status').filter({ hasText: 'Compiling your Rust' })).toBeVisible()
  release()
  await expect(page.getByRole('button', { name: /Run tests/i })).toBeEnabled()
  await expect(exercise.getByText('3 / 4', { exact: true })).toBeVisible()

  const startHeight = (await editor.boundingBox())!.height
  const handle = (await exercise.getByRole('separator', { name: 'Resize the editor' }).boundingBox())!
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
  await page.mouse.down()
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + 120, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await editor.boundingBox())!.height).toBeGreaterThan(startHeight + 100)

  await page.getByRole('button', { name: 'Open the editor full screen' }).click()
  const fullScreen = page.getByRole('dialog', { name: /main\.rs/ })
  await expect(fullScreen).toBeVisible()
  expect((await fullScreen.boundingBox())!.height).toBeGreaterThan((page.viewportSize()?.height ?? 720) * 0.5)
  await expect(fullScreen.getByRole('button', { name: /Run tests/i })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(fullScreen).toHaveCount(0)
})

test('a Rust exercise shows compiler errors in the editor as the learner types', async ({ page }) => {
  const checked: string[] = []
  await page.route('**/api/submissions/check', async route => {
    const body = route.request().postDataJSON() as { lessonSlug: string; code: string }
    checked.push(body.code)
    const broken = body.code.includes('total + points as u64')
    await route.fulfill({ json: {
      supported: true,
      compiled: !broken,
      message: null,
      diagnostics: broken
        ? [{ severity: 'error', message: 'mismatched types: expected `u32`, found `u64` [E0308]', line: 2, column: 5, endLine: 2, endColumn: 26 }]
        : [],
    } })
  })
  await page.addInitScript(() => localStorage.setItem('pathway-onboarding-complete', 'true'))
  await page.goto('/courses/rust-systems/lessons/rust-bindings-types')

  const exercise = page.locator('section').filter({ hasText: 'YOUR TURN' }).last()
  await expect(exercise.locator('.monaco-editor')).toBeVisible()
  await exercise.locator('.monaco-editor textarea').click({ force: true })
  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.insertText('fn add_points(total: u32, points: u32) -> u32 {\n    total + points as u64\n}\n')

  const status = exercise.getByRole('status').filter({ hasText: /error|compiler/i })
  await expect(status.getByRole('button', { name: '1 error' })).toBeVisible()
  await expect(exercise.locator('.monaco-editor .squiggly-error')).toHaveCount(1)
  // Only the latest code is checked, once.
  expect(checked).toHaveLength(1)

  await page.keyboard.press('ControlOrMeta+A')
  await page.keyboard.insertText('fn add_points(total: u32, points: u32) -> u32 {\n    total + points\n}\n')
  await expect(status.getByText('No compiler errors')).toBeVisible()
  await expect(exercise.locator('.monaco-editor .squiggly-error')).toHaveCount(0)
  expect(checked).toHaveLength(2)
})

test('loads the selected Python track for a guest learner', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-course-id', 'python-web')
  })
  await page.goto('/courses/python-web')

  await expect(page.getByRole('heading', { name: 'Values and variables' })).toBeVisible()
  await expect(page.getByText('What is `completed_lessons` in this example?')).toBeVisible()
})

test('loads the Claude Hooks course as presentation-only content', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-course-id', 'claude-engineering')
  })
  await page.goto('/courses/claude-engineering')

  await expect(page).toHaveTitle('Pathway — Claude Engineering')
  await expect(page.getByRole('heading', { name: 'Hooks are lifecycle middleware' })).toBeVisible()
  await expect(page.getByText('LESSON NOTES')).toBeVisible()
  await expect(page.getByRole('button', { name: /Check answer|Run tests/i })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Back' })).toBeDisabled()
  await page.getByRole('button', { name: /Continue/i }).click()
  await expect(page.getByRole('heading', { name: 'Map the agent lifecycle' })).toBeVisible()
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('heading', { name: 'Hooks are lifecycle middleware' })).toBeVisible()
  await page.getByRole('button', { name: /Continue/i }).click()
  await page.getByRole('button', { name: 'Treat hooks as executable infrastructure' }).click()
  await expect(page.getByRole('button', { name: 'Back' })).toBeEnabled()
  await expect(page.getByText('Course complete.')).toBeVisible()
})

test('runs the Claude PreToolUse Hook Playground against simulated Bash commands', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-course-id', 'claude-engineering')
  })
  await page.route('**/api/claude-hooks/evaluate', async route => {
    const body = route.request().postDataJSON() as { command: string }
    const blocked = body.command.includes('rm -rf')
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        matcherMatched: true,
        executed: true,
        exitCode: 0,
        outcome: blocked ? 'denied' : 'no_decision',
        summary: blocked
          ? 'Claude Code would deny the Bash tool call and show Claude the hook reason.'
          : 'The hook succeeded silently. Claude Code would continue through its normal permission flow.',
        reason: blocked ? 'Destructive command blocked by hook' : null,
        stdout: blocked ? '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"Destructive command blocked by hook"}}' : '',
        stderr: '',
        inputJson: JSON.stringify({
          hook_event_name: 'PreToolUse',
          tool_name: 'Bash',
          tool_input: { command: body.command },
        }),
      }),
    })
  })

  await page.goto('/courses/claude-engineering')
  await page.getByRole('button', { name: 'Guard actions before they run' }).click()
  await expect(page.getByRole('heading', { name: 'Run a real PreToolUse hook' })).toBeVisible()
  await page.getByRole('button', { name: 'Run hook' }).click()
  await expect(page.getByText('BLOCKED', { exact: true }).last()).toBeVisible()
  await expect(page.getByText('Destructive command blocked by hook', { exact: true }).last()).toBeVisible()

  await page.getByRole('button', { name: 'Run tests' }).click()
  await page.getByRole('button', { name: 'Run hook' }).click()
  await expect(page.getByText('NO DECISION', { exact: true }).last()).toBeVisible()
  await expect(page.getByText(/normal permission flow/i)).toBeVisible()
})

test('loads Web Development Basics as its own course', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-course-id', 'web-development-basics')
  })
  await page.goto('/courses/web-development-basics')

  await expect(page).toHaveTitle('Pathway — Web Development Basics')
  await expect(page.getByRole('heading', { name: 'How a web application fits together', level: 1 })).toBeVisible()
  await expect(page.getByText('Place the responsibility')).toBeVisible()
})

test('loads Linux CLI Bash Vim and reaches a Bash sandbox exercise', async ({ page }) => {
  await page.route('**/api/progress', route => route.fulfill({ status: 401 }))
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-course-id', 'linux-cli-bash-vim')
    localStorage.setItem('pathway-learner-id', 'linux-cli-ui-guest')
    localStorage.setItem('pathway-completed-lessons:guest:linux-cli-ui-guest', JSON.stringify([
      'linux-shell-terminal',
    ]))
  })
  await page.goto('/courses/linux-cli-bash-vim/lessons/linux-shell-terminal')

  await expect(page).toHaveTitle('Pathway — Linux CLI / Bash / Vim')
  await expect(page.getByRole('heading', { name: 'Understand the terminal, shell, and command', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: 'Navigate with absolute and relative paths' }).click()
  await expect(page.getByText('exercise.sh')).toBeVisible()
  await expect(page.locator('.monaco-editor')).toBeVisible()
  await expect(page.getByRole('button', { name: /Run tests/i })).toBeVisible()
})

test('onboarding exposes Linux CLI Bash Vim as a selectable course', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Select Linux CLI Bash Vim course' }).click()
  await expect(page.getByText('Selected: Linux CLI / Bash / Vim')).toBeVisible()
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  await expect(page).toHaveTitle('Pathway — Linux CLI / Bash / Vim')
  await expect(page.getByRole('heading', { name: 'Understand the terminal, shell, and command', level: 1 })).toBeVisible()
})

test('loads SQLite with SQL syntax highlighting and an editable SQL exercise', async ({ page }) => {
  await page.route('**/api/progress', route => route.fulfill({ status: 401 }))
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-course-id', 'sqlite')
    localStorage.setItem('pathway-learner-id', 'sqlite-ui-guest')
    localStorage.setItem('pathway-completed-lessons:guest:sqlite-ui-guest', JSON.stringify([
      'sqlite-what-it-is',
      'sqlite-cli-db-browser',
      'sqlite-db-browser',
    ]))
  })
  await page.goto('/courses/sqlite/lessons/sqlite-what-it-is')

  await expect(page).toHaveTitle('Pathway — SQLite')
  await expect(page.getByRole('heading', { name: 'Understand what SQLite is', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: 'Create a database and inspect its schema' }).click()
  await expect(page.getByText('exercise.sql')).toBeVisible()
  await expect(page.locator('.monaco-editor')).toBeVisible()
  await expect(page.getByRole('button', { name: /Run tests/i })).toBeVisible()
})

test('onboarding exposes SQLite and the future database family tracks', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Select SQLite course' }).click()
  await expect(page.getByText('Selected: SQLite')).toBeVisible()
  await expect(page.getByText('SQL Server', { exact: true })).toBeVisible()
  await expect(page.getByText('MySQL', { exact: true })).toBeVisible()
  await expect(page.getByText('PostgreSQL', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  await expect(page).toHaveTitle('Pathway — SQLite')
  await expect(page.getByRole('heading', { name: 'Understand what SQLite is', level: 1 })).toBeVisible()
})

test('loads React Lite and reaches a TypeScript exercise without Web Basics lessons', async ({ page }) => {
  await page.route('**/api/progress', route => route.fulfill({ status: 401 }))
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-course-id', 'react-lite')
    localStorage.setItem('pathway-learner-id', 'react-lite-ui-guest')
    localStorage.setItem('pathway-completed-lessons:guest:react-lite-ui-guest', JSON.stringify([
      'react-lite-vite-bootstrap',
      'react-lite-router-tailwind',
      'react-lite-devtools-project-files',
      'react-lite-folder-structure',
    ]))
  })
  await page.goto('/courses/react-lite/lessons/react-lite-vite-bootstrap')

  await expect(page).toHaveTitle('Pathway — React Lite 2026')
  await expect(page.getByRole('heading', { name: 'Bootstrap a modern React application', level: 1 })).toBeVisible()
  await expect(page.getByText("Understand TypeScript's role")).toBeVisible()
  await page.getByRole('button', { name: 'Understand JSX and rendering' }).click()
  await expect(page.getByText('App.tsx')).toBeVisible()
  await expect(page.locator('.monaco-editor')).toBeVisible()
  await expect(page.getByRole('button', { name: /Run tests/i })).toBeVisible()
})

test('loads the selected React enterprise track with a TypeScript exercise editor', async ({ page }) => {
  await page.route('**/api/progress', route => route.fulfill({ status: 401 }))
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-course-id', 'react-enterprise')
  })
  await page.goto('/courses/react-enterprise')

  await expect(page).toHaveTitle('Pathway — React 2026')
  await expect(page.getByRole('heading', { name: 'Bootstrap React with Vite and TypeScript', level: 1 })).toBeVisible()
  await expect(page.getByText('Pick the bootstrap boundary')).toBeVisible()

  const completed = [
    'react-vite-bootstrap',
    'react-router-tailwind-baseline',
    'react-typescript-strict',
    'react-enterprise-folders',
  ]
  await page.evaluate((progress) => {
    const learnerId = localStorage.getItem('pathway-learner-id')
    localStorage.setItem(`pathway-completed-lessons:guest:${learnerId}`, JSON.stringify(progress))
  }, completed)
  await page.reload()
  await page.getByRole('button', { name: 'Build a thin application composition root' }).click()
  await expect(page.getByRole('button', { name: /Run tests/i })).toBeVisible()
  await expect(page.locator('.monaco-editor')).toBeVisible()
  await expect(page.getByText('App.tsx')).toBeVisible()
})

test('loads the selected Git CLI track with a shell exercise editor', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-course-id', 'git-cli')
  })
  await page.goto('/courses/git-cli')

  await expect(page).toHaveTitle('Pathway — Git CLI')
  await expect(page.getByRole('heading', { name: 'Create a repository and read its state', level: 1 })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Initialize the repository', level: 2 })).toBeVisible()
  await expect(page.getByRole('button', { name: /Run tests/i })).toBeVisible()
  await expect(page.locator('.monaco-editor')).toBeVisible()
})

test('loads the selected Rust track for a guest learner', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-course-id', 'rust-systems')
  })
  await page.goto('/courses/rust-systems')

  await expect(page).toHaveTitle('Pathway — Learn Rust')
  await expect(page.getByRole('heading', { name: 'Why Rust? Strengths, trade-offs, installation, and first project', level: 1 })).toBeVisible()
})

test('unlocks resilient HTTP clients after the preceding Python lesson passes', async ({ page }) => {
  const completed = [
    'python-values', 'python-functions', 'python-data-models', 'python-tests-errors', 'python-framework-choice',
    'python-fastapi-endpoint', 'python-flask-composition', 'python-django-product', 'python-persistence', 'python-concurrency',
    'python-security-observability', 'python-project-foundations', 'python-environments-packaging', 'python-control-flow-collections',
    'python-modules-imports', 'python-objects-protocols', 'python-errors-resources'
  ]
  await page.addInitScript((progress) => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-course-id', 'python-web')
    localStorage.setItem('pathway-learner-id', 'python-unlock-guest')
    localStorage.setItem('pathway-completed-lessons:guest:python-unlock-guest', JSON.stringify(progress))
  }, completed)
  await page.route('**/api/progress', route => route.fulfill({ status: 401 }))
  await page.goto('/courses/python-web')

  await page.getByRole('button', { name: 'Test with pytest and a deliberate pyramid' }).click()
  await page.getByRole('button', { name: /The observable status and response contract/i }).click()
  await page.getByRole('button', { name: /Check answer/i }).click()
  await expect(page.getByRole('button', { name: 'Call HTTP services resiliently' })).toBeEnabled()
})

test('does not show legacy browser progress after the owner logs out', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-learner-id', 'new-guest')
    localStorage.setItem('pathway-completed-lessons', JSON.stringify(['foundations-how-code-works']))
  })
  await page.goto('/courses/csharp-dotnet')

  await expect(page.getByRole('button', { name: 'Values and variables locked' })).toBeVisible()
})

test('navigates workspaces and switches tracks from the sidebar', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pathway-onboarding-complete', 'true'))
  await page.goto('/courses/csharp-dotnet')
  await expect(page).toHaveTitle('Pathway — Learn C#')

  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await page.getByRole('button', { name: 'Collapse sidebar' }).click()
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Practice' })).toBeVisible()
  await expect(page.getByText('YOUR TRACK')).toHaveCount(0)
  await page.getByRole('button', { name: 'Expand sidebar' }).click()
  await expect(page.getByText('YOUR TRACK')).toBeVisible()
  await page.getByRole('button', { name: 'Notifications' }).click()
  await expect(page.getByText('No new notifications.')).toBeVisible()

  await page.getByRole('button', { name: 'Practice' }).click()
  await expect(page.getByRole('heading', { name: 'Strengthen the signal.' })).toBeVisible()
  await page.getByRole('button', { name: 'Projects' }).click()
  await expect(page.getByRole('heading', { name: 'Build work worth showing.' })).toBeVisible()
  await page.getByRole('button', { name: 'Learn', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'How code works' })).toBeVisible()

  await page.getByRole('button', { name: /C# 14 \/ .NET 10/i }).click()
  await expect(page.getByRole('menu')).toBeVisible()
  await page.getByRole('menuitem', { name: /Python Web/i }).click()
  await expect(page.getByRole('heading', { name: 'Values and variables' })).toBeVisible()
  await expect(page).toHaveTitle('Pathway — Learn Python')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('pathway-course-id'))).toBe('python-web')
})

test('persists the selected neon accent after a reload', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pathway-onboarding-complete', 'true'))
  await page.goto('/courses/csharp-dotnet')
  await page.getByRole('button', { name: 'Pink theme' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'pink')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-accent', 'pink')
})

test('exposes the learning-experience workspaces for a guest learner', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Continue as guest' }).click()
  await page.getByRole('button', { name: 'Progress' }).click()
  await expect(page.getByRole('heading', { name: 'Make progress visible.' })).toBeVisible()
  await expect(page.getByRole('heading', { name: /checkpoint/i })).toBeVisible()
  await page.getByRole('button', { name: 'Projects' }).click()
  await page.getByRole('button', { name: 'Open workspace →' }).first().click()
  await expect(page.getByRole('button', { name: 'Save' })).toBeVisible()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Workspace saved in this browser. Sign in to sync it across devices.')).toBeVisible()
  await page.getByRole('button', { name: 'Coach' }).click()
  await expect(page.getByRole('button', { name: 'Ask for a next step' })).toBeVisible()
  await page.getByRole('button', { name: 'Community' }).click()
  await expect(page.getByText('PEER REVIEW & OFFICE HOURS')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save collaboration preferences' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Post to community' })).toBeVisible()
})

test('math and engineering lessons offer a calculator that can fill a numeric answer', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pathway-onboarding-complete', 'true'))
  await page.goto('/courses/precalculus/lessons/math-negative-numbers')
  await page.getByRole('button', { name: 'Calculator', exact: true }).click()
  const calculator = page.getByRole('complementary', { name: 'Calculator' })
  const input = calculator.getByLabel('Expression')
  await input.fill('−350 − (−90)')
  await input.press('Enter')
  await expect(calculator.getByText('= −260')).toBeVisible()
  // Grouping is made explicit so learners see how their expression was read.
  await input.fill('2 + 3 × 4')
  await input.press('Enter')
  await expect(calculator.getByText('read as 2 + (3 × 4)')).toBeVisible()
  await calculator.getByRole('button', { name: 'Use in answer' }).first().click()
  await expect(page.locator('#numeric-answer-math-negative-numbers')).toHaveValue('-260')

  // Engineering courses read SI prefixes and parallel combinations.
  await page.goto('/courses/electrical-engineering-foundations/lessons/ee-ohms-law')
  await page.getByRole('button', { name: 'Calculator', exact: true }).click()
  const eeInput = page.getByRole('complementary', { name: 'Calculator' }).getByLabel('Expression')
  await eeInput.fill('10k || 10k')
  await eeInput.press('Enter')
  await expect(page.getByRole('complementary', { name: 'Calculator' }).getByText('= 5,000')).toBeVisible()

  // Courses without numeric work don't show it.
  await page.goto('/courses/git-cli')
  await expect(page.getByRole('button', { name: 'Calculator', exact: true })).toHaveCount(0)
})


test('signed numeric answers can be toggled on mobile-style decimal inputs', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pathway-onboarding-complete', 'true'))
  await page.goto('/courses/precalculus/lessons/math-negative-numbers')
  const answer = page.getByLabel('Numeric answer')
  await answer.fill('260')
  const sign = page.getByRole('button', { name: 'Toggle positive or negative' })
  await sign.click()
  await expect(answer).toHaveValue('-260')
  await expect(sign).toHaveAttribute('aria-pressed', 'true')
  await sign.click()
  await expect(answer).toHaveValue('260')
  await answer.fill('')
  await sign.click()
  await expect(answer).toHaveValue('-')
  await answer.fill('260')
  await page.getByRole('button', { name: /Check answer/i }).click()
  await expect(page.getByText('Correct', { exact: true })).toBeVisible()
})

test('electrical wave graphs update amplitude, period and phase interactively', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pathway-onboarding-complete', 'true'))
  await page.goto('/courses/electrical-engineering-foundations/lessons/ee-wave-phase')
  const graph = page.getByRole('region', { name: 'Interactive wave graph' })
  await expect(graph).toBeVisible()
  const amplitude = graph.getByRole('slider', { name: 'Amplitude' })
  await amplitude.focus()
  await amplitude.press('End')
  await amplitude.press('ArrowLeft')
  await amplitude.press('ArrowLeft')
  const period = graph.getByRole('slider', { name: 'Period' })
  await period.focus()
  await period.press('Home')
  await period.press('ArrowRight')
  const phase = graph.getByRole('slider', { name: 'Phase' })
  await phase.focus()
  await phase.press('End')
  for (let n = 0; n < 6; n++) await phase.press('ArrowLeft')
  await expect(graph.getByRole('img', { name: /Sine graph/ })).toHaveAttribute('aria-label', /amplitude 4, period 1 seconds, phase 90 degrees/)
  await expect(graph.getByText(/value = 4.00/)).toBeVisible()
  await page.goto('/courses/electrical-engineering-foundations/lessons/ee-phasors')
  await expect(page.getByRole('img', { name: /Phasor direction/ })).toBeVisible()
})


test('Algebra I accepts a genuinely negative numeric answer', async ({ request }) => {
  const response = await request.post(`${apiBaseUrl}/api/submissions/validate`, {
    data: { lessonSlug: 'algebra1-slope-from-points', answer: '-3', unit: 'units/unit', code: '' },
  })
  expect(response.ok()).toBeTruthy()
  const result = await response.json()
  expect(result.passed).toBe(true)
})


test('math practice grants feedback but only an eight-question mastery check unlocks progression', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-learner-id', 'mastery-e2e-unique-learner')
  })
  await page.goto('/courses/precalculus/lessons/math-negative-numbers')
  const begin = page.getByRole('button', { name: 'Begin mastery check' })
  await expect(begin).toBeDisabled()
  await page.getByLabel('Numeric answer').fill('260')
  await page.getByRole('button', { name: /Check answer/i }).click()
  await expect(page.getByText('Correct', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Next lesson/i })).toHaveCount(0)
  await expect(begin).toBeEnabled()
  await begin.click()
  await expect(page.getByRole('group', { name: /^Question/ })).toHaveCount(8)
  await page.getByRole('button', { name: /Submit all 8 answers/i }).click()
  await expect(page.getByRole('alert')).toContainText('Answer every question')
  await expect(page.getByRole('button', { name: /Next lesson/i })).toHaveCount(0)
})

test('the base URL shows the course catalogue instead of redirecting to the last course', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('pathway-onboarding-complete', 'true')
    localStorage.setItem('pathway-course-id', 'python-web')
  })
  await page.goto('/')

  const heading = page.getByRole('heading', { name: 'Choose a course', level: 1 })
  await expect(heading).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/')
  await page.reload()
  await expect(heading).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/')

  // The last course is offered as a shortcut, not forced.
  await page.getByRole('button', { name: /Continue where you left off/i }).click()
  await expect.poll(() => new URL(page.url()).pathname).toMatch(/^\/courses\/python-web\/lessons\//)
  await expect(page).toHaveTitle('Pathway — Learn Python')
})

test('on a phone the learner can leave a course from the navigation drawer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => localStorage.setItem('pathway-onboarding-complete', 'true'))
  await page.goto('/courses/csharp-dotnet')
  await expect(page.getByRole('heading', { name: 'How code works' })).toBeVisible()

  await page.getByRole('button', { name: 'Open navigation' }).click()
  const drawer = page.getByRole('dialog', { name: 'Course navigation' })
  await expect(drawer).toBeVisible()
  await drawer.getByRole('button', { name: 'All courses' }).click()

  await expect(page.getByRole('heading', { name: 'Choose a course', level: 1 })).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/')
  await expect(drawer).toHaveCount(0)

  // Another course is reachable from there, and Back returns to the catalogue.
  await page.getByRole('button', { name: /Python Web/i }).first().click()
  await expect(page.getByRole('heading', { name: 'Values and variables' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Choose a course', level: 1 })).toBeVisible()
  expect(new URL(page.url()).pathname).toBe('/')
})

test('the phone navigation drawer switches lessons and closes with Escape', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.addInitScript(() => localStorage.setItem('pathway-onboarding-complete', 'true'))
  await page.goto('/courses/csharp-dotnet')

  await page.getByRole('button', { name: 'Open navigation' }).click()
  const drawer = page.getByRole('dialog', { name: 'Course navigation' })
  await expect(drawer.getByRole('button', { name: 'How code works' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)

  await page.getByRole('button', { name: 'Open navigation' }).click()
  await drawer.getByRole('button', { name: 'Practice' }).click()
  await expect(drawer).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Strengthen the signal.' })).toBeVisible()
})
