/** Chapter-title typeahead matching, including a compact pinyin table. */

/** Common chapter-title characters mapped to their pinyin syllable. */
const PINYIN: Record<string, string> = {
  零: 'ling', 〇: 'ling', 一: 'yi', 二: 'er', 两: 'liang', 三: 'san', 四: 'si', 五: 'wu', 六: 'liu',
  七: 'qi', 八: 'ba', 九: 'jiu', 十: 'shi', 百: 'bai', 千: 'qian', 万: 'wan',
  第: 'di', 章: 'zhang', 卷: 'juan', 回: 'hui', 节: 'jie', 集: 'ji', 部: 'bu', 篇: 'pian', 序: 'xu',
  引: 'yin', 子: 'zi', 终: 'zhong', 大: 'da', 结: 'jie', 局: 'ju', 尾: 'wei', 番: 'fan', 外: 'wai',
  首: 'shou', 录: 'lu', 上: 'shang', 下: 'xia', 中: 'zhong', 前: 'qian', 后: 'hou',
  斗: 'dou', 罗: 'luo', 陆: 'lu', 异: 'yi', 界: 'jie', 唐: 'tang', 情: 'qing', 验: 'yan', 收: 'shou',
  稿: 'gao', 断: 'duan', 桩: 'zhuang', 长: 'chang', 夜: 'ye', 信: 'xin', 件: 'jian', 设: 'she',
  定: 'ding', 事: 'shi', 甲: 'jia', 乙: 'yi', 丙: 'bing', 文: 'wen', 日: 'ri', 期: 'qi', 区: 'qu',
  间: 'jian', 顺: 'shun', 校: 'jiao', 号: 'hao', 用: 'yong', 分: 'fen', 组: 'zu', 筛: 'shai',
  选: 'xuan', 全: 'quan', 书: 'shu', 检: 'jian', 查: 'cha', 逐: 'zhu', 焦: 'jiao', 点: 'dian',
  持: 'chi', 有: 'you', 状: 'zhuang', 态: 'tai', 角: 'jiao', 色: 'se', 时: 'shi', 线: 'xian',
  撤: 'che', 销: 'xiao', 链: 'lian', 权: 'quan', 重: 'zhong',
  的: 'de', 了: 'le', 我: 'wo', 你: 'ni', 他: 'ta', 她: 'ta', 是: 'shi', 在: 'zai', 不: 'bu',
  和: 'he', 与: 'yu', 为: 'wei', 到: 'dao', 把: 'ba', 被: 'bei', 从: 'cong', 向: 'xiang',
  又: 'you', 还: 'hai', 就: 'jiu', 都: 'dou', 也: 'ye', 这: 'zhe', 那: 'na', 个: 'ge',
  们: 'men', 说: 'shuo', 看: 'kan', 走: 'zou', 来: 'lai', 去: 'qu', 里: 'li', 天: 'tian',
  地: 'di', 人: 'ren', 山: 'shan', 水: 'shui', 风: 'feng', 雨: 'yu', 月: 'yue', 年: 'nian',
  光: 'guang', 影: 'ying', 心: 'xin', 手: 'shou', 眼: 'yan', 头: 'tou', 身: 'shen', 声: 'sheng',
  门: 'men', 开: 'kai', 关: 'guan', 死: 'si', 活: 'huo', 生: 'sheng', 老: 'lao', 师: 'shi',
  徒: 'tu', 弟: 'di', 兄: 'xiong', 姐: 'jie', 妹: 'mei', 父: 'fu', 母: 'mu', 王: 'wang',
  皇: 'huang', 帝: 'di', 神: 'shen', 魔: 'mo', 魂: 'hun', 武: 'wu', 器: 'qi', 药: 'yao',
  毒: 'du', 学: 'xue', 院: 'yuan', 城: 'cheng', 村: 'cun', 镇: 'zhen', 河: 'he', 堤: 'di',
  码: 'ma', 灯: 'deng', 笼: 'long', 封: 'feng', 名: 'ming', 字: 'zi', 主: 'zhu', 男: 'nan',
  女: 'nv',
}

const PINYIN_TABLE: Record<string, string> = PINYIN

/** @param text - chapter title or query. @returns lower-case pinyin initials. */
export function chapterPinyinInitials(text: string): string {
  let result = ''
  for (const character of text) {
    const syllable = PINYIN_TABLE[character]
    if (syllable !== undefined) result += syllable[0]
  }
  return result
}

/** @param text - chapter title or query. @returns lower-case concatenated pinyin. */
export function chapterPinyinFull(text: string): string {
  let result = ''
  for (const character of text) {
    const syllable = PINYIN_TABLE[character]
    if (syllable !== undefined) result += syllable
  }
  return result
}

/** Merge the initial pairs and nasal endings commonly confused by speakers. */
function fuzzySyllable(syllable: string): string {
  return syllable
    .replace(/^zh/u, 'z')
    .replace(/^ch/u, 'c')
    .replace(/^sh/u, 's')
    .replace(/^l/u, 'n')
    .replace(/ng$/u, 'n')
}

/** @param text - chapter title. @returns lower-case fuzzy initials. */
function chapterPinyinInitialsFuzzy(text: string): string {
  let result = ''
  for (const character of text) {
    const syllable = PINYIN_TABLE[character]
    if (syllable !== undefined) result += fuzzySyllable(syllable)[0] ?? ''
  }
  return result
}

/** @param text - chapter title. @returns lower-case fuzzy full pinyin. */
function chapterPinyinFullFuzzy(text: string): string {
  let result = ''
  for (const character of text) {
    const syllable = PINYIN_TABLE[character]
    if (syllable !== undefined) result += fuzzySyllable(syllable)
  }
  return result
}

/** @param query - typed pinyin, with optional tone numbers. @returns fuzzy normalized query. */
function fuzzyQuery(query: string): string {
  return query
    .replace(/[1-5]/gu, '')
    .replace(/zh/gu, 'z')
    .replace(/ch/gu, 'c')
    .replace(/sh/gu, 's')
    .replace(/l/gu, 'n')
    .replace(/ng/gu, 'n')
}

/**
 * Rank how a chapter title matches a typeahead query.
 * 2 means direct text or exact pinyin; 1 means fuzzy pinyin; 0 means no match.
 * @param title - chapter title.
 * @param query - lower-case query; ASCII letters also try pinyin, tone numbers are ignored.
 * @returns match rank.
 */
export function chapterTypeaheadRank(title: string, query: string): 0 | 1 | 2 {
  const normalized = query.trim().toLowerCase()
  if (normalized === '') return 0
  if (title.toLowerCase().includes(normalized)) return 2
  const pinyinQuery = normalized.replace(/[1-5]/gu, '')
  if (!/^[a-z]+$/u.test(pinyinQuery)) return 0
  if (chapterPinyinInitials(title).includes(pinyinQuery)
    || chapterPinyinFull(title).includes(pinyinQuery)) return 2
  const fuzzy = fuzzyQuery(pinyinQuery)
  if (chapterPinyinInitialsFuzzy(title).includes(fuzzy)
    || chapterPinyinFullFuzzy(title).includes(fuzzy)) return 1
  return 0
}

/**
 * Match a chapter title by direct text, pinyin initials, full pinyin, fuzzy pinyin, or tone numbers.
 * @param title - chapter title.
 * @param query - lower-case query; ASCII letters also try pinyin.
 * @returns whether the title matches.
 */
export function chapterTypeaheadMatches(title: string, query: string): boolean {
  return chapterTypeaheadRank(title, query) > 0
}
