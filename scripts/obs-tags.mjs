// Keyword tags for NWAC field observations (the fallback when there is no Claude reading of them):
// what the snow surface was like, signs of instability, weather and access, from the observer's English text.
// kind: inst (instability), ok (looked for instability, found none), surf (snow surface), wx (weather), access.
const RULES = [
  ['inst', /shooting cracks?|cracks? (?:shot|propagat)|widespread crack/i, '裂纹扩展 (shooting cracks)', 'shooting cracks'],
  ['inst', /whumpf|collaps/i, '塌陷 (whumpf)', 'collapsing'],
  ['inst', /remote(?:ly)?[- ]trigger/i, '远程触发', 'remote trigger'],
  ['inst', /(?:skier|rider|we|I)[- ]triggered|triggered (?:a|an|two|several) (?:small |large )?(?:avalanche|slide|slab|wind slab|storm slab)/i, '人为触发', 'human-triggered'],
  ['inst', /\b(?:ECTP|ECT ?P|propagat(?:ed|ion) (?:in|across)|PST.{0,10}end)/i, '测试扩展', 'test propagated'],
  ['ok', /no (?:signs of |obvious |immediate signs of |significant )?(?:instability|cracking|collapsing|whumpf)/i, '未见不稳定', 'no instability seen'],
  ['surf', /bottomless|deep (?:pow|powder)|blower|over the head|face shots?/i, '深粉', 'deep powder'],
  ['surf', /\bpow(?:der)?\b/i, '粉雪', 'powder'],
  ['surf', /wind[- ]?buff/i, 'wind buff', 'wind buff'],
  ['surf', /wind[- ](?:affected|board|pack(?:ed)?|scoured|swept|hammered|crust)|sastrugi|scoured/i, '风吹雪面', 'wind-affected'],
  ['surf', /breakable crust|breakable/i, 'breakable crust', 'breakable crust'],
  ['surf', /rain crust/i, 'rain crust', 'rain crust'],
  ['surf', /melt[- ]?freeze|sun crust/i, 'melt-freeze / sun crust', 'melt-freeze crust'],
  ['surf', /supportive crust|ski[- ]supportive/i, '承重 crust', 'supportive crust'],
  ['surf', /graupel/i, 'graupel', 'graupel'],
  ['surf', /surface hoar|\bhoar\b/i, 'surface hoar', 'surface hoar'],
  ['surf', /facet/i, 'facets', 'facets'],
  ['surf', /\b(?:wet|slush|moist|cement|mashed potato|sticky|heavy) (?:snow|surface|conditions)|\bslush\b|\bsticky\b/i, '湿重', 'wet / heavy'],
  ['surf', /\b(?:icy|ice|bulletproof|firm|hard ?pack(?:ed)?|refrozen)\b/i, '硬/冰', 'firm / icy'],
  ['wx', /(?:extremely|very|strong|raging|howling|high|gusty|ripping) winds?|winds? (?:were |was )?(?:raging|howling|ripping|strong|gusting)|plumes?|blowing snow|wind transport/i, '大风 / 风吹雪', 'strong wind / blowing snow'],
  ['wx', /\brain(?:ed|ing)?\b(?! crust)/i, '下雨', 'rain'],
  ['wx', /whiteout|flat light|poor visibility|low visibility|socked in/i, '能见度差', 'poor visibility'],
  ['access', /alders?|logs?\b|brush|bushes|thin cover|shallow|rocks? (?:poking|showing|exposed)|early season hazards|creeks? (?:open|crossing)/i, '底子薄 / 障碍多', 'thin cover / obstacles'],
  ['access', /skin(?:ned)? from (?:the )?(?:car|parking|lot|trailhead)/i, '车边能上皮', 'skinned from the car'],
];

/** → [{kind, zh, en}] (each rule at most once; "powder" dropped when "deep powder" matched). */
export function obsTags(text) {
  const t = String(text || '');
  const out = [];
  for (const [kind, re, zh, en] of RULES) if (re.test(t)) out.push({ kind, zh, en });
  if (out.some(x => x.en === 'deep powder')) return out.filter(x => x.en !== 'powder');
  return out;
}
