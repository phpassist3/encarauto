import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { DATA_DIR } from './db.js'
import type { LanguageCode, TranslationResponse } from './types.js'

const TRANSLATION_CACHE_FILE = path.join(DATA_DIR, 'translations.json')
const SUPPORTED_LANGUAGES: LanguageCode[] = ['en', 'ru', 'ar', 'zh']

const TRANSLATION_OVERRIDES: Partial<Record<LanguageCode, Record<string, string>>> = {
  en: {
    가솔린: 'Gasoline',
    '가솔린+전기': 'Gasoline + Electric',
    디젤: 'Diesel',
    전기: 'Electric',
    'LPG(일반인 구입)': 'LPG',
    경기: 'Gyeonggi-do',
    경남: 'Gyeongnam',
    경북: 'Gyeongbuk',
    광주: 'Gwangju',
    대구: 'Daegu',
    대전: 'Daejeon',
    부산: 'Busan',
    서울: 'Seoul',
    세종: 'Sejong',
    울산: 'Ulsan',
    인천: 'Incheon',
    전남: 'Jeonnam',
    전북: 'Jeonbuk',
    제주: 'Jeju',
    충남: 'Chungnam',
    충북: 'Chungbuk',
    강원: 'Gangwon',
  },
  ru: {
    가솔린: 'Бензин',
    '가솔린+전기': 'Бензин + электромотор',
    디젤: 'Дизель',
    전기: 'Электро',
    'LPG(일반인 구입)': 'LPG',
    경기: 'Кёнгидо',
    경남: 'Кённам',
    경북: 'Кёнбук',
    광주: 'Кванджу',
    대구: 'Тэгу',
    대전: 'Тэджон',
    부산: 'Пусан',
    서울: 'Сеул',
    세종: 'Седжон',
    울산: 'Ульсан',
    인천: 'Инчхон',
    전남: 'Чолланамдо',
    전북: 'Чоллабукто',
    제주: 'Чеджу',
    충남: 'Чхунчхоннамдо',
    충북: 'Чхунчхонбукто',
    강원: 'Канвондо',
  },
  ar: {
    가솔린: 'بنزين',
    '가솔린+전기': 'بنزين + كهرباء',
    디젤: 'ديزل',
    전기: 'كهربائي',
    'LPG(일반인 구입)': 'غاز LPG',
    경기: 'غيونغي-دو',
    경남: 'غيونغنام',
    경북: 'غيونغبوك',
    광주: 'غوانغجو',
    대구: 'دايغو',
    대전: 'دايجون',
    부산: 'بوسان',
    서울: 'سيول',
    세종: 'سيجونغ',
    울산: 'أولسان',
    인천: 'إنتشون',
    전남: 'جولانام-دو',
    전북: 'جولابوك-دو',
    제주: 'جيجو',
    충남: 'تشونغنام',
    충북: 'تشونغبوك',
    강원: 'غانغوون',
  },
  zh: {
    가솔린: '汽油',
    '가솔린+전기': '汽油 + 电动',
    디젤: '柴油',
    전기: '电动',
    'LPG(일반인 구입)': 'LPG',
    경기: '京畿道',
    경남: '庆尚南道',
    경북: '庆尚北道',
    광주: '光州',
    대구: '大邱',
    대전: '大田',
    부산: '釜山',
    서울: '首尔',
    세종: '世宗',
    울산: '蔚山',
    인천: '仁川',
    전남: '全罗南道',
    전북: '全罗北道',
    제주: '济州',
    충남: '忠清南道',
    충북: '忠清北道',
    강원: '江原道',
  },
}

type TranslationCache = Partial<Record<LanguageCode, Record<string, string>>>

let cacheLoaded = false
let translationCache: TranslationCache = {}
let persistPromise: Promise<void> | null = null

async function ensureCacheLoaded(): Promise<void> {
  if (cacheLoaded) {
    return
  }

  cacheLoaded = true

  try {
    const raw = await readFile(TRANSLATION_CACHE_FILE, 'utf8')
    translationCache = JSON.parse(raw) as TranslationCache
  } catch {
    translationCache = {}
  }
}

async function persistCache(): Promise<void> {
  if (!persistPromise) {
    persistPromise = (async () => {
      await mkdir(DATA_DIR, { recursive: true })
      await writeFile(TRANSLATION_CACHE_FILE, JSON.stringify(translationCache, null, 2), 'utf8')
    })().finally(() => {
      persistPromise = null
    })
  }

  await persistPromise
}

function getCacheBucket(language: LanguageCode): Record<string, string> {
  const existing = translationCache[language]
  if (existing) {
    return existing
  }

  const created: Record<string, string> = {}
  translationCache[language] = created
  return created
}

function parseTranslatedText(payload: unknown): string {
  if (!Array.isArray(payload) || !Array.isArray(payload[0])) {
    throw new Error('Unexpected Google Translate response')
  }

  const segments = payload[0] as unknown[]
  return segments
    .map((segment) => (Array.isArray(segment) && typeof segment[0] === 'string' ? segment[0] : ''))
    .join('')
    .trim()
}

async function translateWithGoogle(text: string, language: LanguageCode): Promise<string> {
  const params = new URLSearchParams({
    client: 'gtx',
    sl: 'auto',
    tl: language,
    dt: 't',
    q: text,
  })

  const response = await fetch(`https://translate.googleapis.com/translate_a/single?${params.toString()}`, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36',
      Accept: 'application/json,text/plain,*/*',
    },
  })

  if (!response.ok) {
    throw new Error(`Google Translate returned ${response.status}`)
  }

  return parseTranslatedText((await response.json()) as unknown) || text
}

async function translateMissingTexts(texts: string[], language: LanguageCode): Promise<Record<string, string>> {
  const bucket = getCacheBucket(language)
  const overrides = TRANSLATION_OVERRIDES[language] ?? {}

  for (const [source, translated] of Object.entries(overrides)) {
    bucket[source] = translated
  }

  const missingTexts = texts.filter((text) => !bucket[text])

  if (missingTexts.length === 0) {
    return bucket
  }

  for (const text of missingTexts) {
    bucket[text] = await translateWithGoogle(text, language)
  }

  await persistCache()
  return bucket
}

export async function translateTexts(texts: string[], language: LanguageCode): Promise<TranslationResponse> {
  if (!SUPPORTED_LANGUAGES.includes(language)) {
    throw new Error(`Unsupported translation language: ${language}`)
  }

  await ensureCacheLoaded()
  const uniqueTexts = [...new Set(texts.map((text) => text.trim()).filter(Boolean))]

  if (uniqueTexts.length === 0) {
    return {
      language,
      translations: {},
    }
  }

  const bucket = await translateMissingTexts(uniqueTexts, language)

  return {
    language,
    translations: Object.fromEntries(uniqueTexts.map((text) => [text, bucket[text] ?? text])),
  }
}
