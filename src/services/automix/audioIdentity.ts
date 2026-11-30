// src/services/automix/audioIdentity.ts
//
// 「这是不是同一份音频」的判定，只有这一份实现。
//
// 音源直链带一串一次性参数（`deadline` / `expires` / `token` / `sign` / `wsSecret` /
// 时间戳），每次签发都不同；同一份音频真正稳定的标识在**路径**上，以及少量语义参数
// （音质档位 `level` / `quality` / `bitrate`）。拿整条 URL 当缓存键，等于每次重新解析
// 都算一次新音频 —— 缓存命中率归零，门面的复用层就白做了。
//
// 规则与 Kotlin `InstrumentalStore.stableUrlIdentity` 同源：路径 + 白名单参数（按键名
// 排序）。两边都写死了同一张白名单，`test/unit/contracts/audioIdentityParity.test.ts`
// 读 Kotlin 源码对账，谁单独改了都会红。

/**
 * 真正决定「是不是同一份音频」的查询参数。
 *
 * 只放音质 / 时长 / 轨道这类语义项：它们变了就是另一段音频，键该跟着变。
 * 白名单比黑名单安全 —— 平台新加一个签名参数时，默认按「会变」处理，
 * 只是多跑一次分离，不会串台。
 */
export const STABLE_QUERY_KEYS: readonly string[] = [
    'level', 'quality', 'bitrate', 'br', 'format', 'codec',
    'qn', 'fnval', 'sk', 'duration', 'mediaid', 'mtype',
];

const stableKeys = new Set(STABLE_QUERY_KEYS);

/** `level=2` → `level`；没有等号时整段就是键名（与 Kotlin 的 substringBefore 同义）。 */
const nameOf = (pair: string): string => {
    const eq = pair.indexOf('=');
    return (eq >= 0 ? pair.slice(0, eq) : pair).toLowerCase();
};

/**
 * 把一条可能带签名的音频地址压成稳定身份（路径 + 语义参数）。
 *
 * 与 Kotlin 逐字对齐，包括「没有 scheme 时整条当路径」「没有查询串时只回路径」这两个边界。
 */
export const audioIdentity = (url: string): string => {
    if (!url) return '';
    const schemeAt = url.indexOf('://');
    const withoutScheme = schemeAt >= 0 ? url.slice(schemeAt + 3) : url;
    const slash = withoutScheme.indexOf('/');
    const pathAndQuery = slash >= 0 ? withoutScheme.slice(slash + 1) : '';
    const queryAt = pathAndQuery.indexOf('?');
    const path = queryAt >= 0 ? pathAndQuery.slice(0, queryAt) : pathAndQuery;
    const query = queryAt >= 0 ? pathAndQuery.slice(queryAt + 1) : '';
    if (!query) return path;
    const identityParams = query
        .split('&')
        .filter((pair) => stableKeys.has(nameOf(pair)))
        .sort();
    return identityParams.length ? `${path}?${identityParams.join('&')}` : path;
};
