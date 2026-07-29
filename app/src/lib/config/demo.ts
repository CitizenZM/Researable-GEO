import type { VisibilityConfig } from "./schema";

/**
 * DEMO_CONFIG — L1 定义层样例配置.
 *
 * 虚构 TV/显示品牌 "Auralis" 在 US 市场的完整种子配置.
 * 用途: 向导预填 / 演示看板 (docs/system_docs/visibility_dashboard.html 的数据口径) / 单测夹具.
 *
 * 不变式: 换品牌/品类只改这份对象, L2–L5 算法零改动.
 * 所有数值均为样例 (volume_confidence = "estimated"), 非真实采集.
 */
export const DEMO_CONFIG: VisibilityConfig = {
  meta: {
    run_id: "demo-auralis-us-2026q3",
    run_mode: "one_shot",
    created_at: "2026-07-01T00:00:00Z",
    locale: "en-US",
  },

  brand: {
    name: "Auralis",
    official_domains: ["auralis.com", "us.auralis.com", "shop.auralis.com"],
    brand_tech_terms: [
      "QuantumLite",
      "TrueGlare Pro",
      "MotionFlow 240",
      "AuraOS",
      "MiniLED Precision Dimming",
      "CinemaCal",
    ],
    product_skus: [
      {
        sku: "AURALIS-QX9-65",
        tier: "flagship",
        asin: "B0DQX965AU",
        bestbuy_sku: "6598211",
        price: 1799.99,
        core_usp:
          "QuantumLite Mini-LED with 2,400-nit peak brightness and 1,152 local dimming zones — holds contrast in full daylight",
        target_scene: "亮房间观影 / bright sunlit living room, 4K120 HDR movie nights",
      },
      {
        sku: "AURALIS-QX7-55",
        tier: "mid",
        asin: "B0DQX755AU",
        bestbuy_sku: "6598204",
        price: 899.99,
        core_usp:
          "MotionFlow 240 native 144Hz panel with 4K120 HDMI 2.1 on all four ports and 9.2ms input lag",
        target_scene: "4K120 游戏 / PS5 & Xbox Series X console gaming, competitive FPS",
      },
      {
        sku: "AURALIS-A5-50",
        tier: "entry",
        asin: "B0DA550AUR",
        bestbuy_sku: "6598180",
        price: 379.99,
        core_usp:
          "Sub-$400 4K QLED with Dolby Vision and AuraOS — flagship color pipeline at an entry price",
        target_scene: "性价比首台 4K / first 4K TV for a bedroom or dorm, budget shoppers",
      },
      {
        sku: "AURALIS-EC8-65",
        tier: "vertical",
        asin: "B0DEC865AU",
        price: 1299.99,
        core_usp:
          "TrueGlare Pro matte anti-reflective coating plus low-blue-light CinemaCal mode, TÜV Eye Comfort certified",
        target_scene: "护眼长时观看 / eye-comfort viewing for screen-sensitive households, bright-room glare control",
      },
      {
        sku: "AURALIS-QX9-85",
        tier: "flagship",
        asin: "B0DQX985AU",
        bestbuy_sku: "6598233",
        price: 2999.99,
        core_usp:
          "85-inch QuantumLite Mini-LED with CinemaCal factory calibration — big-screen flagship under $3,000",
        target_scene: "大屏家庭影院 / large open-plan family room, sports watch parties",
      },
      {
        sku: "AURALIS-SB5-SOUND",
        tier: "vertical",
        asin: "B0DSB5SNAU",
        price: 249.99,
        core_usp:
          "Dolby Atmos soundbar that auto-pairs with AuraOS for one-remote control and lip-sync calibration",
        target_scene: "客厅音画一体升级 / TV bundle upsell for living room audio",
      },
    ],
  },

  competitors: [
    {
      name: "Samsung",
      domains: ["samsung.com", "news.samsung.com"],
      skus: ["QN90F", "S95F", "DU8000"],
      tier: "flagship",
      role_note:
        "覆盖最广 · AI 与 SERP 的默认答案锚点; 品牌力 + 全价格带铺货, 几乎每问必出现",
    },
    {
      name: "LG",
      domains: ["lg.com", "lgnewsroom.com"],
      skus: ["C5 OLED", "G5 OLED", "QNED85"],
      tier: "flagship",
      role_note:
        "OLED 心智垄断 · 在 '游戏电视' 与 '影院观影' 两类问题上被优先推荐, 是高端对位主要对手",
    },
    {
      name: "TCL",
      domains: ["tcl.com", "tclusa.com"],
      skus: ["QM8K", "QM6K", "S5"],
      tier: "mid",
      role_note:
        "性价比走量 · 与本品价格带重叠最高; 在 'best TV under $1000' 类问题里是直接同台竞品",
    },
    {
      name: "Hisense",
      domains: ["hisense-usa.com", "hisense.com"],
      skus: ["U8QG", "U7QG", "A6N"],
      tier: "mid",
      role_note:
        "亮度参数战主导者 · 用 nits 数字抢 '亮房间' 场景心智, 是本品旗舰 USP 的正面对手",
    },
    {
      name: "Roku",
      domains: ["roku.com"],
      skus: ["Roku Plus Series", "Roku Pro Series"],
      tier: "substitute",
      role_note:
        "替代型 · 以系统体验和低价切入入门段, 侵蚀本品 entry SKU 的购买决策层问题",
    },
  ],

  category: {
    name: "TV",
    market: "US",
    currency: "USD",
    price_bands: ["<$500", "$500-1000", "$1000-2000", "$2000-3000", ">$3000"],
    spec_axes: [
      "尺寸段 (43/50/55/65/75/85 inch)",
      "面板技术 (OLED / Mini-LED / QLED / LED)",
      "峰值亮度 (nits)",
      "刷新率 (60/120/144Hz)",
      "本地调光分区数",
      "HDR 格式 (Dolby Vision / HDR10+)",
      "智能系统 (AuraOS / Tizen / webOS / Google TV / Roku OS)",
    ],
    category_special_rules: {
      authority_sources: [
        "rtings.com",
        "nytimes.com/wirecutter",
        "cnet.com",
        "reviewed.com",
        "hdtvtest.co.uk",
        "avsforum.com",
        "displayspecifications.com",
      ],
      must_include_channels: ["bestbuy.com", "walmart.com", "costco.com"],
    },
  },

  mindword_taxonomy: [
    {
      name: "品牌技术词指名",
      intent_type: "brand_tech",
      funnel_layer: "brand_direct",
      seed_queries: [
        "what is Auralis QuantumLite",
        "Auralis TrueGlare Pro explained",
        "is AuraOS any good",
      ],
    },
    {
      name: "品牌值不值",
      intent_type: "brand_tech",
      funnel_layer: "brand_direct",
      seed_queries: ["is Auralis a good TV brand", "Auralis QX9 worth it 2026"],
    },
    {
      name: "亮房间抗反光",
      intent_type: "experience",
      funnel_layer: "pain_point",
      seed_queries: [
        "best TV for a bright living room",
        "TV that doesn't glare in sunlight",
        "anti reflective TV screen daytime",
      ],
    },
    {
      name: "护眼久看不累",
      intent_type: "experience",
      funnel_layer: "pain_point",
      seed_queries: [
        "best TV for eye strain",
        "low blue light TV",
        "matte TV screen easy on eyes",
      ],
    },
    {
      name: "运动画面不拖影",
      intent_type: "experience",
      funnel_layer: "pain_point",
      seed_queries: ["TV with no motion blur for sports", "best TV for watching football"],
    },
    {
      name: "游戏主机 4K120",
      intent_type: "task",
      funnel_layer: "attribute",
      seed_queries: [
        "best TV for PS5 4K 120Hz",
        "HDMI 2.1 TV low input lag",
        "best gaming TV 2026",
      ],
    },
    {
      name: "家庭影院观影",
      intent_type: "task",
      funnel_layer: "attribute",
      seed_queries: ["best TV for movies in a dark room", "TV with Dolby Vision for home theater"],
    },
    {
      name: "峰值亮度规格",
      intent_type: "task",
      funnel_layer: "attribute",
      seed_queries: ["how many nits do I need for a bright room", "brightest TV 2026 nits"],
    },
    {
      name: "面板技术路线",
      intent_type: "generic",
      funnel_layer: "comparison",
      seed_queries: ["Mini-LED vs OLED which is better", "QLED vs OLED 2026"],
    },
    {
      name: "品牌对比同台",
      intent_type: "generic",
      funnel_layer: "comparison",
      seed_queries: [
        "Auralis vs TCL vs Hisense",
        "Samsung QN90F vs Auralis QX9",
      ],
    },
    {
      name: "性价比预算带",
      intent_type: "price",
      funnel_layer: "category_discovery",
      seed_queries: [
        "best TV under $1000",
        "best budget 4K TV 2026",
        "best value TV for the money",
      ],
    },
    {
      name: "促销何时买",
      intent_type: "price",
      funnel_layer: "purchase",
      seed_queries: ["when is the best time to buy a TV", "Black Friday TV deals 2026"],
    },
    {
      name: "去哪买最划算",
      intent_type: "generic",
      funnel_layer: "purchase",
      seed_queries: ["where to buy Auralis QX9 cheapest", "Best Buy vs Amazon TV price"],
    },
    {
      name: "人群场景推荐",
      intent_type: "audience",
      funnel_layer: "category_discovery",
      seed_queries: [
        "best TV for a small apartment",
        "best TV for seniors easy remote",
        "best TV for a kids playroom",
      ],
    },
    {
      name: "泛品类首选榜",
      intent_type: "generic",
      funnel_layer: "category_discovery",
      seed_queries: ["best TV 2026", "top rated TVs right now", "which TV should I buy"],
    },
  ],

  question_set: [
    {
      id: "Q01",
      text: "What are the best TVs to buy in 2026?",
      funnel_layer: "category_discovery",
      mindword_class: "泛品类首选榜",
      same_stage_competitors: ["Samsung", "LG", "TCL", "Hisense"],
    },
    {
      id: "Q02",
      text: "Best TV for a bright living room 2026",
      funnel_layer: "pain_point",
      mindword_class: "亮房间抗反光",
      same_stage_competitors: ["Samsung", "Hisense", "TCL"],
    },
    {
      id: "Q03",
      text: "Which TV is easiest on the eyes for long viewing sessions?",
      funnel_layer: "pain_point",
      mindword_class: "护眼久看不累",
      same_stage_competitors: ["LG", "Samsung"],
    },
    {
      id: "Q04",
      text: "Best TV for watching sports with no motion blur",
      funnel_layer: "pain_point",
      mindword_class: "运动画面不拖影",
      same_stage_competitors: ["LG", "Samsung", "Hisense"],
    },
    {
      id: "Q05",
      text: "Best TV for PS5 and Xbox Series X with 4K 120Hz and low input lag",
      funnel_layer: "attribute",
      mindword_class: "游戏主机 4K120",
      same_stage_competitors: ["LG", "Samsung", "TCL"],
    },
    {
      id: "Q06",
      text: "How many nits of peak brightness do I actually need for a sunlit room?",
      funnel_layer: "attribute",
      mindword_class: "峰值亮度规格",
      same_stage_competitors: ["Hisense", "Samsung"],
    },
    {
      id: "Q07",
      text: "Mini-LED vs OLED in 2026 — which should I buy?",
      funnel_layer: "comparison",
      mindword_class: "面板技术路线",
      same_stage_competitors: ["LG", "Samsung", "Hisense", "TCL"],
    },
    {
      id: "Q08",
      text: "Auralis QX9 vs TCL QM8K vs Hisense U8QG — which 65-inch is better?",
      funnel_layer: "comparison",
      mindword_class: "品牌对比同台",
      same_stage_competitors: ["TCL", "Hisense", "Samsung"],
    },
    {
      id: "Q09",
      text: "Is Auralis a good TV brand, and is the QX9 worth the money?",
      funnel_layer: "brand_direct",
      mindword_class: "品牌值不值",
      same_stage_competitors: ["TCL", "Hisense"],
    },
    {
      id: "Q10",
      text: "What is Auralis QuantumLite Mini-LED and how does it differ from regular QLED?",
      funnel_layer: "brand_direct",
      mindword_class: "品牌技术词指名",
      same_stage_competitors: ["Samsung", "TCL"],
    },
    {
      id: "Q11",
      text: "Best TV under $1000 for a family room",
      funnel_layer: "category_discovery",
      mindword_class: "性价比预算带",
      same_stage_competitors: ["TCL", "Hisense", "Roku"],
    },
    {
      id: "Q12",
      text: "Where can I buy the Auralis QX9 65-inch for the lowest price right now?",
      funnel_layer: "purchase",
      mindword_class: "去哪买最划算",
      same_stage_competitors: ["Samsung", "TCL"],
    },
    {
      id: "Q13",
      text: "Is it worth waiting for Black Friday to buy a new 4K TV?",
      funnel_layer: "purchase",
      mindword_class: "促销何时买",
      same_stage_competitors: ["Samsung", "TCL", "Hisense", "Roku"],
    },
    {
      id: "Q14",
      text: "Best TV for a small apartment where the couch is close to the screen",
      funnel_layer: "category_discovery",
      mindword_class: "人群场景推荐",
      same_stage_competitors: ["Roku", "TCL", "Samsung"],
    },
  ],

  ai_engines: [
    { name: "Perplexity", type: "web_retrieval", collector: "api" },
    { name: "ChatGPT", type: "training_knowledge", collector: "browser" },
    { name: "Gemini", type: "training_knowledge", collector: "api" },
    { name: "DeepSeek", type: "training_knowledge", collector: "api" },
  ],

  keyword_set: [
    {
      term: "best tv 2026",
      intent: "commercial",
      mapped_usp: "QuantumLite Mini-LED 旗舰画质",
      monthly_volume: 90500,
      volume_confidence: "estimated",
    },
    {
      term: "best tv for bright room",
      intent: "commercial",
      mapped_usp: "2,400-nit 峰值亮度 + TrueGlare Pro 抗反光",
      monthly_volume: 14800,
      volume_confidence: "estimated",
    },
    {
      term: "best gaming tv",
      intent: "commercial",
      mapped_usp: "MotionFlow 240 / 144Hz + HDMI 2.1 ×4",
      monthly_volume: 12100,
      volume_confidence: "estimated",
    },
    {
      term: "best tv under 1000",
      intent: "commercial",
      mapped_usp: "QX7 中端价位旗舰色彩管线",
      monthly_volume: 9900,
      volume_confidence: "estimated",
    },
    {
      term: "mini led vs oled",
      intent: "informational",
      mapped_usp: "Mini-LED 亮度优势叙事",
      monthly_volume: 8100,
      volume_confidence: "estimated",
    },
    {
      term: "anti glare tv",
      intent: "commercial",
      mapped_usp: "TrueGlare Pro 哑光抗反光涂层",
      monthly_volume: 3600,
      volume_confidence: "estimated",
    },
    {
      term: "best tv for eye strain",
      intent: "informational",
      mapped_usp: "CinemaCal 低蓝光 + TÜV Eye Comfort 认证",
      monthly_volume: 2400,
      volume_confidence: "estimated",
    },
    {
      term: "brightest tv nits",
      intent: "informational",
      mapped_usp: "2,400-nit 峰值亮度实测",
      monthly_volume: 1900,
      volume_confidence: "estimated",
    },
    {
      term: "buy auralis qx9 65",
      intent: "transactional",
      mapped_usp: "旗舰 SKU 直购",
      monthly_volume: 720,
      volume_confidence: "real",
    },
    {
      term: "auralis tv",
      intent: "navigational",
      mapped_usp: "品牌词防守",
      monthly_volume: 480,
      volume_confidence: "real",
    },
  ],

  channels: {
    ecom_marketplaces: [
      "amazon.com",
      "bestbuy.com",
      "walmart.com",
      "costco.com",
      "target.com",
    ],
    communities: [
      "r/4kTV",
      "r/hometheater",
      "r/Televisions",
      "r/OLED_Gaming",
      "r/BudgetAudiophile",
      "avsforum.com",
      "quora.com",
    ],
    video_platforms: ["youtube.com", "tiktok.com", "instagram.com"],
    pr_sources: ["google_news", "gdelt", "prnewswire.com", "businesswire.com"],
  },

  weights: {
    geo_score: { appearance: 40, rank: 25, sov: 20, official_cited: 15 },
    ice: {
      intent_weight: {
        commercial: 1.0,
        transactional: 1.2,
        informational: 0.7,
        navigational: 0.4,
      },
    },
  },

  domain_blacklist: [
    "slickdeals.net",
    "dealnews.com",
    "coupons.com",
    "retailmenot.com",
    "groupon.com",
    "aliexpress.com",
    "temu.com",
    "wish.com",
    "pinterest.com",
    "*.local-tv-station.*",
    "*.blogspot.com",
    "*.wordpress.com",
    "content-farm-reviews.net",
  ],

  integrity_rules: {
    causation_r_threshold: 0.6,
    no_fabrication: true,
    confidence_labels: ["real", "measured", "sample", "estimated"],
  },
};
