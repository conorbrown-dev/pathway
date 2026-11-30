// Guards the Rust course order: the code a learner has to WRITE for a lesson's exercise may only use
// concepts taught in that lesson or an earlier one. Learner-written code is the reference solution
// minus the lines the starter already gives. If this fails, either move the lesson, or give the
// scaffolding in the starter, or teach the concept earlier. Do not just loosen the map below.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const coursesDir = fileURLToPath(new URL('../../backend/Pathway.Content/Courses/', import.meta.url))
const solutionsDir = fileURLToPath(new URL('./rust-solutions/', import.meta.url))
const canRun = existsSync(coursesDir)

// concept -> [regex over learner-written code, slug of the lesson that teaches it]
const concepts = {
  'Option / Some / None': [/\bOption<|\bSome\(|\bNone\b/, 'rust-option-result'],
  'Result / Ok / Err': [/\bResult<|\bOk\(|\bErr\(/, 'rust-option-result'],
  'the ? operator': [/\w\?[;.\s)]|\)\?/, 'rust-option-result'],
  'if let / while let': [/\bif let\b|\bwhile let\b|\blet Some|\blet Ok/, 'rust-option-result'],
  'closures': [/(?:\(|,\s*|=\s*|\bmove\s+)\|[^|\n]*\|/, 'rust-iterators-closures'],
  'iterator adapters': [/\.iter\(\)|\.map\(|\.filter\(|\.collect|\.into_iter|\.sum\(|\.fold\(|\.zip\(|\.enumerate\(|\.windows|\.chunks|\.iter_mut/, 'rust-iterators-closures'],
  'sort_by / max_by': [/sort_by|sort_unstable_by|max_by|min_by/, 'rust-iterators-closures'],
  'struct definitions': [/\bstruct \w+/, 'rust-structs-enums'],
  'enum definitions': [/\benum \w+/, 'rust-structs-enums'],
  'impl blocks': [/\bimpl\b/, 'rust-structs-enums'],
  '#[derive]': [/#\[derive/, 'rust-structs-enums'],
  'traits': [/\btrait \w+|\bdyn\b/, 'rust-traits-generics'],
  'generics': [/fn \w+<[A-Z]|struct \w+<[A-Z]|impl<[A-Z]/, 'rust-traits-generics'],
  'lifetimes': [/<'a|&'a /, 'rust-lifetimes'],
  'Box': [/\bBox<|Box::new/, 'rust-smart-pointers'],
  'Rc / Arc / RefCell / Mutex': [/\bRc\b|\bArc\b|\bRefCell|\bMutex\b|\bRwLock/, 'rust-smart-pointers'],
  'threads and channels': [/thread::|mpsc/, 'rust-concurrency-send-sync'],
  'async / await': [/\basync\b|\.await/, 'rust-async-tokio'],
  'unsafe': [/\bunsafe\b/, 'rust-memory-addresses-raw'],
  'modules': [/\bmod \w+|\bpub\b/, 'rust-crates-modules'],
  'HashMap / BTreeMap / HashSet': [/\bHashMap\b|\bBTreeMap\b|\bHashSet\b/, 'rust-collections-strings'],
  'entry API': [/\.entry\(/, 'rust-collections-strings'],
}

function rustLessonOrder(curriculum) {
  const start = curriculum.indexOf('("rust-computer-model"')
  const slugs = []
  for (const m of curriculum.slice(start).matchAll(/^\s*\("(rust-[a-z0-9-]+)"/gm)) {
    if (slugs.includes(m[1])) break
    slugs.push(m[1])
  }
  return slugs
}

function startersBySlug() {
  const starters = new Map()
  for (const file of readdirSync(coursesDir).filter(f => /^Rust.*\.cs$/.test(f))) {
    const text = readFileSync(coursesDir + file, 'utf8')
    const methods = [...text.matchAll(/private static Lesson (Rust\w+)\(Lesson lesson\)/g)]
    methods.forEach((m, i) => {
      const slug = m[1].replace(/(?<!^)(?=[A-Z])/g, '-').toLowerCase()
      const section = text.slice(m.index, i + 1 < methods.length ? methods[i + 1].index : text.length)
      const raws = [...section.matchAll(/"""(.*?)"""/gs)].map(r => r[1]).filter(r => !r.includes('## ') && r.includes('fn '))
      const starter = raws.find(r => r.includes('todo!()')) ?? raws.at(-1) ?? ''
      starters.set(slug, starter)
    })
  }
  return starters
}

const strip = line => line.replace(/\s+/g, '')
function learnerWritten(solution, starter) {
  const given = new Set(starter.split('\n').map(strip))
  return solution
    .split('\n')
    .filter(line => strip(line) && !given.has(strip(line)) && !line.trim().startsWith('//'))
    .map(line => line.replace(/\/\/.*/, ''))
    .join('\n')
}

test('learner-written exercise code only uses concepts from the same or earlier lessons', { skip: !canRun }, () => {
  const order = rustLessonOrder(readFileSync(coursesDir + 'Curriculum.cs', 'utf8'))
  const position = new Map(order.map((slug, i) => [slug, i]))
  const starters = startersBySlug()
  const problems = []
  for (const file of readdirSync(solutionsDir).filter(f => /^rust-[a-z0-9-]+\.pass\.rs$/.test(f))) {
    const slug = file.replace('.pass.rs', '')
    if (!position.has(slug)) continue
    const code = learnerWritten(readFileSync(solutionsDir + file, 'utf8'), starters.get(slug) ?? '')
    for (const [name, [pattern, teaches]] of Object.entries(concepts)) {
      if (!position.has(teaches)) continue
      if (position.get(teaches) > position.get(slug) && pattern.test(code)) {
        problems.push(`${slug} needs ${name}, which ${teaches} teaches later`)
      }
    }
  }
  assert.deepEqual(problems, [], `Reorder the lessons or provide the scaffolding in the starter:\n${problems.join('\n')}`)
})
