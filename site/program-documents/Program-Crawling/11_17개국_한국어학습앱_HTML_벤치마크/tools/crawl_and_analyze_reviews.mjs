// tools/crawler/crawl_and_analyze_reviews.mjs
import fs from 'node:fs';
import path from 'node:path';

// 조사 대상 핵심 경쟁 앱 목록 및 스토어 ID (17개국 커버리지로 확장)
const APPS = [
  { name: 'Teuida (트위다)', id: '1457532562', countries: ['us', 'jp', 'vn', 'kr', 'ph', 'id', 'th'], category: '한국어 1인칭 스피킹' },
  { name: 'Speak (스픽)', id: '1286609883', countries: ['kr', 'us', 'jp', 'mx', 'br'], category: 'AI 스피킹/대화' },
  { name: 'Duolingo (듀오링고)', id: '570060128', countries: ['us', 'kr', 'jp', 'vn', 'mx', 'ru', 'br', 'ph', 'id', 'th'], category: '종합 게이미피케이션' },
  { name: 'LingoDeer (링고디어)', id: '1171406383', countries: ['us', 'vn', 'jp', 'kr', 'ru', 'br'], category: '동아시아 언어/문법' },
  { name: 'Cake (케이크)', id: '1350465491', countries: ['kr', 'vn', 'th', 'us', 'id', 'ph', 'my'], category: '영상 쉐도잉 회화' },
  { name: 'HeyKorea', id: '1540306173', countries: ['vn', 'us', 'kr', 'th', 'id', 'ph', 'my'], category: '베트남/글로벌 한국어 기초' },
  { name: 'Falou', id: '1460579936', countries: ['us', 'mx', 'kr', 'br', 'ru'], category: '실전 빠른 회화' },
  { name: 'Memrise', id: '635966718', countries: ['us', 'mx', 'kr', 'ru', 'br'], category: '원어민 영상/단어' },
];

async function fetchReviews(appId, country) {
  const url = `https://itunes.apple.com/${country}/rss/customerreviews/id=${appId}/sortBy=mostRecent/json`;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (!res.ok) return [];
    const data = await res.json();
    const entries = data.feed?.entry || [];
    return entries.slice(1).map(e => ({
      appId,
      country,
      id: e.id?.label,
      author: e.author?.name?.label,
      rating: parseInt(e['im:rating']?.label || '0', 10),
      title: e.title?.label || '',
      content: e.content?.label || '',
      version: e['im:version']?.label || '',
    }));
  } catch (err) {
    console.error(`Failed to fetch reviews for ${appId} in ${country}:`, err.message);
    return [];
  }
}

// 키워드 기반 불만 및 칭찬 분류 사전
const PAIN_POINT_CATEGORIES = {
  voice_recognition: ['pronunciation', 'mic', 'microphone', 'recognize', 'voice', 'accent', 'hear', '발음', '마이크', '인식', '못 알아', '음성인식', 'nhận diện'],
  monetization: ['paywall', 'expensive', 'subscription', 'free', 'cost', 'charge', 'money', 'cancel', 'trial', '결제', '구독', '돈', '유료', '비싸', '광고', 'đắt', 'tiền'],
  pacing_difficulty: ['too fast', 'too slow', 'fast', 'slow', 'hard', 'difficult', 'beginner', 'grammar', 'explanation', '빠르', '느리', '어려', '설명', '문법'],
  offline_bugs: ['offline', 'internet', 'crash', 'freeze', 'loading', 'bug', 'error', '오프라인', '렉', '오류', '튕김', '멈춤', 'lỗi'],
  repetitive_boredom: ['repetitive', 'boring', 'tedious', 'same', 'robot', '지루', '반복', '기계음', '어색', 'chán'],
};

const PRAISE_CATEGORIES = {
  speaking_confidence: ['confident', 'confidence', 'speak', 'speaking', 'accent', 'out loud', 'practice', '자신감', '말하기', '스피킹', '입이 트', '입 밖으로'],
  fun_addictive: ['fun', 'enjoy', 'game', 'addictive', 'streak', '재미', '스트릭', '게임', '매일'],
  real_life_practical: ['real life', 'useful', 'daily', 'practical', 'native', 'natural', 'culture', '실제', '자연스러운', '실생활', '유용'],
  bite_sized: ['bite', 'short', 'quick', '5 min', '10 min', 'commute', '하루 5분', '짧아서', '간편'],
};

function analyzeReviews(allReviews) {
  const result = {
    totalCount: allReviews.length,
    byRating: { positive: 0, neutral: 0, negative: 0 },
    painPoints: { voice_recognition: [], monetization: [], pacing_difficulty: [], offline_bugs: [], repetitive_boredom: [] },
    praises: { speaking_confidence: [], fun_addictive: [], real_life_practical: [], bite_sized: [] },
    appBreakdown: {},
  };

  for (const r of allReviews) {
    const text = `${r.title} ${r.content}`.toLowerCase();
    if (r.rating >= 4) result.byRating.positive++;
    else if (r.rating === 3) result.byRating.neutral++;
    else if (r.rating <= 2) result.byRating.negative++;

    // 앱별 분류
    if (!result.appBreakdown[r.appName]) {
      result.appBreakdown[r.appName] = { positive: [], negative: [], all: [] };
    }
    result.appBreakdown[r.appName].all.push(r);
    if (r.rating >= 4) result.appBreakdown[r.appName].positive.push(r);
    if (r.rating <= 2) result.appBreakdown[r.appName].negative.push(r);

    // 부정 리뷰 원인 분석
    if (r.rating <= 3) {
      for (const [cat, kws] of Object.entries(PAIN_POINT_CATEGORIES)) {
        if (kws.some(kw => text.includes(kw.toLowerCase()))) {
          result.painPoints[cat].push({ app: r.appName, rating: r.rating, title: r.title, content: r.content, country: r.country });
        }
      }
    }

    // 긍정 리뷰 요인 분석
    if (r.rating >= 4) {
      for (const [cat, kws] of Object.entries(PRAISE_CATEGORIES)) {
        if (kws.some(kw => text.includes(kw.toLowerCase()))) {
          result.praises[cat].push({ app: r.appName, rating: r.rating, title: r.title, content: r.content, country: r.country });
        }
      }
    }
  }

  return result;
}

async function run() {
  console.log('🔥 [병렬 크롤링 시작] 17개국 주요 경쟁사 실제 사용자 후기 수집 중...');
  const allReviews = [];

  const tasks = [];
  for (const app of APPS) {
    for (const c of app.countries) {
      tasks.push(
        fetchReviews(app.id, c).then(reviews => {
          console.log(`✓ ${app.name} (${c.toUpperCase()}) : ${reviews.length}개 수집 완료`);
          reviews.forEach(r => {
            r.appName = app.name;
            r.appCategory = app.category;
            allReviews.push(r);
          });
        })
      );
    }
  }

  await Promise.all(tasks);
  console.log(`\n총 ${allReviews.length}개의 실제 사용자 후기 수집 완료! 정밀 분석 시작...`);

  const analysis = analyzeReviews(allReviews);

  const outDir = path.resolve('competitor-profiles', 'crawl_results');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'reviews_raw.json'), JSON.stringify(allReviews, null, 2), 'utf8');
  fs.writeFileSync(path.join(outDir, 'reviews_analysis.json'), JSON.stringify(analysis, null, 2), 'utf8');

  console.log(`✅ 결과 저장 완료: ${path.join(outDir, 'reviews_analysis.json')}`);
}

run();
