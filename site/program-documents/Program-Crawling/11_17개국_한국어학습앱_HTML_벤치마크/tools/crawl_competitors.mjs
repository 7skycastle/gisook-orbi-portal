// tools/crawler/crawl_competitors.mjs
import fs from 'node:fs';
import path from 'node:path';

// 대상 국가 정의: 17개 전체 언어팩 국가 + 글로벌/한국
const TARGET_REGIONS = [
  { id: 'global', country: 'US', label: '글로벌 (Global / US)', terms: ['learn korean', 'language learning', 'speak korean'] },
  { id: 'kr', country: 'KR', label: '대한민국 (Korea / KR)', terms: ['영어 스피킹', '외국어 학습', '스픽', '듀오링고'] },
  { id: 'us', country: 'US', label: '미국 (US)', terms: ['learn korean', 'speak korean', 'korean language'] },
  { id: 'jp', country: 'JP', label: '일본 (Japan / JP)', terms: ['韓国語 勉強', '韓国語 会話', '韓国語 学習'] },
  { id: 'cn', country: 'CN', label: '중국 (China / CN)', terms: ['韩语 学习', '韩国语 口语', '韩语 零基础'] },
  { id: 'vn', country: 'VN', label: '베트남 (Vietnam / VN)', terms: ['học tiếng hàn', 'tiếng hàn giao tiếp', 'tự học tiếng hàn'] },
  { id: 'mx', country: 'MX', label: '멕시코/히스패닉 (Mexico / MX)', terms: ['aprender coreano', 'idioma coreano', 'hablar coreano'] },
  { id: 'id', country: 'ID', label: '인도네시아 (Indonesia / ID)', terms: ['belajar bahasa korea', 'bahasa korea pemula', 'cakap korea'] },
  { id: 'th', country: 'TH', label: '태국 (Thailand / TH)', terms: ['เรียนภาษาเกาหลี', 'ภาษาเกาหลี พูด', 'เกาหลี'] },
  { id: 'my', country: 'MY', label: '말레이시아 (Malaysia / MY)', terms: ['belajar bahasa korea', 'learn korean language'] },
  { id: 'kh', country: 'KH', label: '캄보디아 (Cambodia / KH)', terms: ['learn korean', 'korean language speaking', 'រៀនភាសាកូរ៉េ'] },
  { id: 'mm', country: 'MM', label: '미얀마 (Myanmar / MM)', terms: ['korean speaking', 'learn korean', 'eps topik', 'ကိုရီးယားစာ'] },
  // 신규 확장 7개국 전수 추가
  { id: 'la', country: 'LA', label: '라오스 (Laos / LA)', terms: ['learn korean', 'korean speaking', 'ພາສາເກົາຫຼີ'] },
  { id: 'ph', country: 'PH', label: '필리핀 (Philippines / PH)', terms: ['learn korean', 'korean speaking', 'salitang korean'] },
  { id: 'ru', country: 'RU', label: '러시아 (Russia / RU)', terms: ['корейский язык', 'учить корейский', 'корейский разговорник'] },
  { id: 'np', country: 'NP', label: '네팔 (Nepal / NP)', terms: ['learn korean', 'eps topik', 'कोरियन भाषा'] },
  { id: 'br', country: 'BR', label: '브라질 (Brazil / BR)', terms: ['aprender coreano', 'falar coreano', 'coreano para iniciantes'] },
  { id: 'lk', country: 'LK', label: '스리랑카 (Sri Lanka / LK)', terms: ['learn korean', 'eps topik', 'කොරියානු භාෂාව'] },
  { id: 'bd', country: 'BD', label: '방글라데시 (Bangladesh / BD)', terms: ['learn korean', 'eps topik', 'কোরিয়ান ভাষা'] },
];

async function fetchAppStore(country, term) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&country=${country}&entity=software&limit=15`;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results || []).map(item => ({
      platform: 'App Store (iOS)',
      id: item.trackId,
      bundleId: item.bundleId,
      name: item.trackName,
      developer: item.artistName,
      rating: item.averageUserRating ? Number(item.averageUserRating.toFixed(2)) : null,
      ratingCount: item.userRatingCount || 0,
      price: item.formattedPrice || 'Free',
      genres: item.genres || [],
      description: (item.description || '').slice(0, 300),
      url: item.trackViewUrl,
      iconUrl: item.artworkUrl100,
      version: item.version,
    }));
  } catch (err) {
    console.error(`App Store fetch failed for ${country} - ${term}:`, err.message);
    return [];
  }
}

async function run() {
  console.log('🚀 17개 전 국가별 App Store 경쟁 앱 크롤링 시작...');
  const resultsByRegion = {};

  for (const region of TARGET_REGIONS) {
    console.log(`\n[수집 중] ${region.label}...`);
    const map = new Map();

    for (const term of region.terms) {
      const items = await fetchAppStore(region.country, term);
      for (const item of items) {
        if (!map.has(item.name)) {
          map.set(item.name, item);
        }
      }
      // API 레이트 리밋 방지
      await new Promise(r => setTimeout(r, 400));
    }

    const uniqueApps = Array.from(map.values())
      .sort((a, b) => (b.ratingCount || 0) - (a.ratingCount || 0))
      .slice(0, 20);

    resultsByRegion[region.id] = {
      label: region.label,
      crawledAt: new Date().toISOString(),
      count: uniqueApps.length,
      apps: uniqueApps,
    };

    console.log(`✓ ${region.label}: ${uniqueApps.length}개 유효 앱 수집 완료`);
  }

  const outDir = path.resolve('competitor-profiles/crawl_results');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'appstore_competitors.json');
  fs.writeFileSync(outPath, JSON.stringify(resultsByRegion, null, 2), 'utf-8');

  console.log(`\n🎉 17개 전 국가 크롤링 완료! 저장 경로: ${outPath}`);
}

run();
