#!/usr/bin/env node
/**
 * Merge one market pull request after the manual review checklist.
 *
 * This is the manual merge step: it refuses anything the maintainer did not
 * review — a PR that touches files other than the catalog, an unmergeable head,
 * a non-main base, or a failing check. The JSON shape comes from
 * `gh pr view --json`; the checks shape from `gh pr checks --json`.
 */
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'

const DEFAULT_REPO = 'DrizzleGig/magua-market'
const DEFAULT_ALLOWED = ['plugins.json']
const MERGE_METHODS = new Set(['merge', 'squash', 'rebase'])
const PASSING_CHECKS = new Set(['SUCCESS', 'SKIPPED', 'NEUTRAL'])

/**
 * Decide whether one reviewed PR may be merged.
 * @param pr - `gh pr view --json number,title,state,isDraft,mergeable,baseRefName,files`.
 * @param options - allowed repository-relative files and whether checks were read.
 * @param checks - `gh pr checks --json name,state` rows, when checks were read.
 * @returns the blocking problems, empty when the PR may be merged.
 */
export function planMerge(pr, options, checks) {
  const problems = []
  const allowed = new Set(options.allowedFiles)
  if (pr.state !== 'OPEN') problems.push(`PR ${pr.number} is ${pr.state}, not OPEN`)
  if (pr.isDraft === true) problems.push(`PR ${pr.number} is a draft`)
  if (pr.mergeable !== 'MERGEABLE') problems.push(`PR ${pr.number} is not mergeable (${pr.mergeable ?? 'unknown'})`)
  if (pr.baseRefName !== options.base) problems.push(`PR ${pr.number} targets ${pr.baseRefName ?? 'unknown'}, not ${options.base}`)
  const files = Array.isArray(pr.files) ? pr.files.map(file => file.path) : []
  if (files.length === 0) problems.push(`PR ${pr.number} changes no files`)
  for (const file of files) {
    if (!allowed.has(file)) problems.push(`PR ${pr.number} changes ${file}; allowed files: ${[...allowed].join(', ')}`)
  }
  if (options.skipChecks !== true) {
    if (!Array.isArray(checks) || checks.length === 0) problems.push(`PR ${pr.number} has no checks`)
    else for (const check of checks) {
      if (!PASSING_CHECKS.has(check.state)) problems.push(`check ${check.name} is ${check.state}`)
    }
  }
  return problems
}

function gh(args) {
  const result = execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  return result.trim()
}

/**
 * Run one gh command, keeping a non-zero exit inspectable: `gh pr checks` exits
 * non-zero when a check fails or is pending, and that JSON is still the answer.
 * @param args - gh arguments.
 * @returns stdout, stderr, and the exit status.
 */
function ghResult(args) {
  try {
    return { stdout: gh(args), stderr: '', status: 0 }
  } catch (error) {
    return {
      stdout: typeof error?.stdout === 'string' ? error.stdout.trim() : '',
      stderr: typeof error?.stderr === 'string' ? error.stderr.trim() : String(error?.message ?? error),
      status: typeof error?.status === 'number' ? error.status : 1,
    }
  }
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    options: {
      repo: { type: 'string' },
      base: { type: 'string' },
      method: { type: 'string' },
      'allow-files': { type: 'string' },
      'skip-checks': { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean' },
    },
    allowPositionals: true,
  })
  if (values.help || positionals.length !== 1) {
    console.log(`Usage: node market/merge-pr.mjs <pr-number> [options]

Merges one reviewed market PR after verifying the manual checklist machinery:
  --repo <owner/repo>     default ${DEFAULT_REPO}
  --base <branch>         default main
  --method <m>            merge|squash|rebase (default merge)
  --allow-files <a,b>     files the PR may change (default ${DEFAULT_ALLOWED.join(',')})
  --skip-checks           merge without reading gh pr checks
  --dry-run               verify and print, merge nothing`)
    process.exit(positionals.length === 0 || values.help ? 0 : 2)
  }
  const number = positionals[0]
  if (!/^\d+$/u.test(number)) {
    console.error(`merge-pr: not a PR number: ${number}`)
    process.exit(2)
  }
  const repo = values.repo ?? DEFAULT_REPO
  const base = values.base ?? 'main'
  const method = values.method ?? 'merge'
  if (!MERGE_METHODS.has(method)) {
    console.error(`merge-pr: --method must be one of ${[...MERGE_METHODS].join(', ')}`)
    process.exit(2)
  }
  const allowedFiles = (values['allow-files'] ?? DEFAULT_ALLOWED.join(','))
    .split(',').map(file => file.trim()).filter(Boolean)
  const options = { base, allowedFiles, skipChecks: values['skip-checks'] === true }

  let pr
  let checks
  const viewed = ghResult(['pr', 'view', number, '--repo', repo, '--json',
    'number,title,state,isDraft,mergeable,baseRefName,headRefName,files'])
  if (viewed.status !== 0 || viewed.stdout === '') {
    console.error(`merge-pr: gh pr view failed: ${viewed.stderr}`)
    process.exit(1)
  }
  pr = JSON.parse(viewed.stdout)
  if (options.skipChecks !== true) {
    const listed = ghResult(['pr', 'checks', number, '--repo', repo, '--json', 'name,state'])
    try {
      checks = JSON.parse(listed.stdout)
    } catch {
      console.error(`merge-pr: gh pr checks failed: ${listed.stderr}`)
      process.exit(1)
    }
  }

  const problems = planMerge(pr, options, checks)
  if (problems.length > 0) {
    console.error(problems.map(problem => `merge-pr: ${problem}`).join('\n'))
    process.exit(1)
  }
  console.log(`PR #${pr.number} ${pr.title} (${pr.headRefName} -> ${pr.baseRefName}) is ready to ${method}`)
  if (values['dry-run'] === true) {
    console.log('merge-pr: dry run; merged nothing')
    process.exit(0)
  }
  try {
    gh(['pr', 'merge', number, '--repo', repo, `--${method}`, '--delete-branch'])
  } catch (error) {
    console.error(`merge-pr: merge failed: ${String(error?.stderr ?? error?.message ?? error).trim()}`)
    process.exit(1)
  }
  console.log(`merge-pr: merged #${number}; sync the catalog into the build repository with market/sync-from.mjs`)
}
