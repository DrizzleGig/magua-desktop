/** Build and write one creative-mode SKILL.md draft for review and later install. */
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { CREATIVE_BODY_MAX_CHARS as MAX_BODY } from '@magua/novel-core'

/** Input taken from one creative note. */
export interface CreativeSkillInput {
  readonly title: string
  readonly body: string
}

/** A generated draft directory and its validated metadata. */
export interface CreativeSkillDraft {
  readonly name: string
  readonly description: string
  readonly directory: string
  readonly bytes: number
}

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
const SLUG = /[^a-z0-9]+/gu

/**
 * @param title - note title used for the branch name.
 * @returns a stable kebab-case skill name, falling back to a title hash.
 */
export function creativeSkillName(title: string): string {
  const ascii = title.toLowerCase().replace(SLUG, '-').replace(/^-|-$/gu, '')
  if (ascii !== '' && ascii.length <= 48) return `magua-creative-${ascii}`
  const digest = createHash('sha256').update(title).digest('hex').slice(0, 8)
  return `magua-creative-${digest}`
}

/**
 * @param input - note title and body.
 * @returns SKILL.md content with validated YAML frontmatter.
 */
export function renderCreativeSkill(input: CreativeSkillInput): string {
  const title = input.title.trim()
  const body = input.body.trim()
  if (title === '') throw new Error('创造笔记标题不能为空')
  if (body === '') throw new Error('创造笔记正文不能为空')
  if (body.length > MAX_BODY) throw new Error(`创造笔记正文超过 ${String(MAX_BODY)} 字符`)
  const name = creativeSkillName(title)
  if (!NAME.test(name)) throw new Error('Skill 名称不是合法 kebab-case')
  const description = body.replace(/\s+/gu, ' ').slice(0, 120)
  return [
    '---',
    `name: ${name}`,
    `description: ${JSON.stringify(description)}`,
    'version: 0.1.0',
    '---',
    '',
    `# ${title}`,
    '',
    '由 Magua 创造工作台导出的 Skill 草稿。安装前请复核说明与步骤。',
    '',
    body,
    '',
  ].join('\n')
}

/** Owns the draft directories that can later be passed to `LocalSkillStore.install`. */
export class CreativeSkillStore {
  readonly #root: string

  /**
   * @param root - draft root; defaults to `$DSH_HOME/magua/creative-skills`.
   */
  constructor(root = join(resolveDshHome(), 'magua', 'creative-skills')) {
    this.#root = root
  }

  /**
   * Write one draft, replacing the same-name draft atomically enough for a review.
   * @param input - note title and body.
   * @returns the draft location and metadata.
   */
  async write(input: CreativeSkillInput): Promise<CreativeSkillDraft> {
    const markdown = renderCreativeSkill(input)
    const name = creativeSkillName(input.title)
    const directory = join(this.#root, name)
    await mkdir(directory, { recursive: true })
    const file = join(directory, 'SKILL.md')
    await writeFile(file, markdown, 'utf8')
    const bytes = Buffer.byteLength(markdown, 'utf8')
    // Read back once so a partial write cannot be reported as a usable draft.
    if ((await readFile(file, 'utf8')) !== markdown) {
      await rm(directory, { recursive: true, force: true })
      throw new Error('Skill 草稿写入校验失败')
    }
    return {
      name,
      description: markdown.split('\n')[2] ?? '',
      directory,
      bytes,
    }
  }
}

/** A restricted, declarative template directory. It never contains executable code. */
export interface CreativeRestrictedTemplate {
  readonly name: string
  readonly directory: string
  readonly bytes: number
}

/**
 * @param input - note title and body.
 * @returns the SKILL.md draft plus metadata-only template.json.
 */
export function renderRestrictedTemplate(input: CreativeSkillInput): { name: string; markdown: string; json: string } {
  const markdown = renderCreativeSkill(input)
  const name = creativeSkillName(input.title)
  const description = input.body.replace(/\s+/gu, ' ').slice(0, 120)
  const template = {
    schemaVersion: 1,
    kind: 'magua-restricted-creative-template',
    name,
    description,
    execution: 'disabled',
    sandbox: 'unverified',
    network: 'disabled',
    files: ['SKILL.md', 'template.json'],
    sourceDigest: `sha256:${createHash('sha256').update(markdown).digest('hex')}`,
  }
  return { name, markdown, json: `${JSON.stringify(template, undefined, 2)}\n` }
}

/** Owns declarative templates that carry no executable payload. */
export class CreativeTemplateStore {
  readonly #root: string

  /**
   * @param root - template root; defaults to `$DSH_HOME/magua/creative-templates`.
   */
  constructor(root = join(resolveDshHome(), 'magua', 'creative-templates')) {
    this.#root = root
  }

  /**
   * Write one template directory and verify both files.
   * @param input - note title and body.
   * @returns the template location and total byte size.
   */
  async write(input: CreativeSkillInput): Promise<CreativeRestrictedTemplate> {
    const { name, markdown, json } = renderRestrictedTemplate(input)
    const directory = join(this.#root, name)
    await mkdir(directory, { recursive: true })
    const skillFile = join(directory, 'SKILL.md')
    const templateFile = join(directory, 'template.json')
    await writeFile(skillFile, markdown, 'utf8')
    await writeFile(templateFile, json, 'utf8')
    if ((await readFile(skillFile, 'utf8')) !== markdown || (await readFile(templateFile, 'utf8')) !== json) {
      await rm(directory, { recursive: true, force: true })
      throw new Error('受限模板写入校验失败')
    }
    return { name, directory, bytes: Buffer.byteLength(markdown, 'utf8') + Buffer.byteLength(json, 'utf8') }
  }
}
