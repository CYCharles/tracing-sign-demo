/**
 * 签名页字数分流工具（纯 JS，跨端零依赖）
 */
export const LANDSCAPE_SIGN_MAX_CHARS = 3;
export const LANDSCAPE_SIGN_PAGE = '/sign/canvas/canvas';
export const SINGLE_CHAR_SIGN_PAGE = '/sign/canvas/single';

/** 统计姓名中参与书写的有效字符数（忽略空白与少数民族间隔点，正确兼容 CJK 扩展区代理对） */
export function countSignatureChars(rawName) {
	const text = String(rawName == null ? '' : rawName).trim();
	if (!text) return 0;
	const cleaned = text.replace(/[\s·•‧・.。，,、\-_—]+/g, '');
	return Array.from(cleaned).length;
}

/** 姓名超过阈值字数（默认 3 字）时使用竖屏逐字签名；小于等于阈值使用横屏全名签名 */
export function shouldUseSingleCharSign(rawName, maxLandscapeChars = LANDSCAPE_SIGN_MAX_CHARS) {
	return countSignatureChars(rawName) > maxLandscapeChars;
}

/** 根据姓名长度构建目标签名页 URL */
export function buildSignaturePageUrl(rawName, options = {}) {
	const name = String(rawName == null ? '' : rawName).trim();
	const opts = options || {};
	const from = String(opts.from || '').trim();
	const maxChars = opts.maxLandscapeChars != null ? opts.maxLandscapeChars : LANDSCAPE_SIGN_MAX_CHARS;
	const landscapePage = opts.landscapePage || LANDSCAPE_SIGN_PAGE;
	const singlePage = opts.singlePage || SINGLE_CHAR_SIGN_PAGE;
	const pagePath = shouldUseSingleCharSign(name, maxChars) ? singlePage : landscapePage;
	const params = [];
	if (from) params.push('from=' + encodeURIComponent(from));
	if (name) params.push('name=' + encodeURIComponent(name));
	return params.length ? `${pagePath}?${params.join('&')}` : pagePath;
}

/** 按优先级解析待签姓名 */
export function resolveSignerName(sources = {}) {
	const candidates = [
		sources.queryName,
		sources.serverName,
		sources.draftName,
		sources.idCardName,
		sources.memberInfoName,
		sources.userName
	];
	for (let i = 0; i < candidates.length; i++) {
		const val = String(candidates[i] == null ? '' : candidates[i]).trim();
		if (val && val !== 'undefined' && val !== 'null') {
			return val;
		}
	}
	return '';
}

export default {
	LANDSCAPE_SIGN_MAX_CHARS,
	LANDSCAPE_SIGN_PAGE,
	SINGLE_CHAR_SIGN_PAGE,
	countSignatureChars,
	shouldUseSingleCharSign,
	buildSignaturePageUrl,
	resolveSignerName
};
