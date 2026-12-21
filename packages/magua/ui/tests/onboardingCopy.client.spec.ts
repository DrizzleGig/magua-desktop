/** Onboarding copy stays accurate across the five shipped languages. */
import { describe, expect, it } from 'vitest'
import { en, ja, ko, zh, zhTW } from '../src/client/locales.ts'

type LocaleCopy = {
  readonly name: string
  readonly dict: Record<string, string>
  readonly oldBody: string
  readonly body: string
  readonly isolatedBody: string
  readonly bodyForbidden: RegExp
  readonly creative: string
  readonly creativeForbidden: RegExp
  readonly creativeRequired: readonly RegExp[]
}

const LOCALES: readonly LocaleCopy[] = [
  {
    name: 'zh',
    dict: zh,
    oldBody: '四种模式共享同一个书库',
    body: '选择一种创作模式开始；之后可从侧栏「切换模式」回到这里。',
    isolatedBody: '每种模式拥有独立的会话、资料和工作区。',
    bodyForbidden: /书库|共享/u,
    creative: '制作插件与 Skill，在沙箱中验证。',
    creativeForbidden: /自由|头脑风暴|画布|提示词探索|短篇实验/u,
    creativeRequired: [/插件/u, /Skill/u, /沙箱/u, /验证/u],
  },
  {
    name: 'en',
    dict: en,
    oldBody: 'All four modes share one library',
    body: 'Choose a creative mode to get started; use Switch mode in the sidebar to return here later.',
    isolatedBody: 'Each mode has its own sessions, materials, and workspace.',
    bodyForbidden: /share|shared|library/iu,
    creative: 'Build plugins and Skills and verify them in a sandbox.',
    creativeForbidden: /canvas|brainstorm|prompt|free/iu,
    creativeRequired: [/plugin/iu, /Skill/u, /sandbox/iu, /verify/iu],
  },
  {
    name: 'zh-TW',
    dict: zhTW,
    oldBody: '四種模式共用同一個書庫',
    body: '選擇一種創作模式開始；之後可從側欄「切換模式」回到這裡。',
    isolatedBody: '每種模式擁有獨立的會話、資料和工作區。',
    bodyForbidden: /書庫|共用|共享/u,
    creative: '製作外掛與 Skill，在沙箱中驗證。',
    creativeForbidden: /自由|頭腦風暴|畫布|提示詞探索|短篇實驗/u,
    creativeRequired: [/外掛/u, /Skill/u, /沙箱/u, /驗證/u],
  },
  {
    name: 'ja',
    dict: ja,
    oldBody: '4 つのモードは同じ書庫を共有します',
    body: '創作モードを選んで始めましょう。あとからサイドバーの「モードを切り替える」でここに戻れます。',
    isolatedBody: '各モードは独自のセッション、資料、ワークスペースを持ちます。',
    bodyForbidden: /書庫|共有/u,
    creative: 'プラグインと Skill を作り、サンドボックスで検証します。',
    creativeForbidden: /自由|発想|キャンバス|プロンプト|短編実験/u,
    creativeRequired: [/プラグイン/u, /Skill/u, /サンドボックス/u, /検証/u],
  },
  {
    name: 'ko',
    dict: ko,
    oldBody: '네 가지 모드는 하나의 서재를 공유합니다',
    body: '창작 모드를 선택해 시작하세요. 나중에 사이드바의 「모드 전환」으로 이곳에 다시 돌아올 수 있습니다.',
    isolatedBody: '각 모드는 독립된 세션, 자료, 작업 공간을 가집니다.',
    bodyForbidden: /서재|공유/u,
    creative: '플러그인과 Skill을 만들고 샌드박스에서 검증합니다.',
    creativeForbidden: /자유|브레인스토밍|캔버스|프롬프트|단편 실험/u,
    creativeRequired: [/플러그인/u, /Skill/u, /샌드박스/u, /검증/u],
  },
]

describe('onboarding copy', () => {
  it('removes the shared-library promise from the launch body in every language', () => {
    for (const locale of LOCALES) {
      expect(locale.dict['onboarding.launch.body'], locale.name).toBe(locale.body)
      expect(locale.dict['onboarding.launch.bodyIsolated'], locale.name).toBe(locale.isolatedBody)
      expect(JSON.stringify(locale.dict), locale.name).not.toContain(locale.oldBody)
      expect(locale.dict['onboarding.launch.body'], locale.name).not.toMatch(locale.bodyForbidden)
    }
  })

  it('describes creative by its design copy, not a free sandbox', () => {
    for (const locale of LOCALES) {
      const creative = locale.dict['onboarding.launch.desc.creative'] ?? ''
      expect(creative, locale.name).toBe(locale.creative)
      expect(creative, locale.name).not.toMatch(locale.creativeForbidden)
      for (const required of locale.creativeRequired) expect(creative, locale.name).toMatch(required)
    }
  })

  it('has no numbered onboarding step labels that conflict with conditional first-run phases', () => {
    for (const locale of LOCALES) {
      expect(Object.keys(locale.dict).filter(key => /^onboarding\.(?:intro\.|launch\.)?step$/u.test(key)), locale.name).toEqual([])
    }
  })
})
