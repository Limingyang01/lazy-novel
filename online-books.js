const SEARCH_SOURCES = [
	['biqvge', '笔趣阁'],
	['quark', '夸克／书旗'],
	['fanqie', '番茄小说'],
	['qidian', '起点中文网']
]
const DISCOVERY_SITES = new Set(['biqvge', 'qidian', 'quark', 'fanqie', 'ciweimao', 'sfacg', 'shaonianmeng'])

function toOnlineBook(book) {
	if (
		typeof book?.title !== 'string' ||
		!book.title.trim() ||
		typeof book.sourceUrl !== 'string' ||
		book.bookKind === '漫画'
	)
		return
	let url
	try {
		url = new URL(book.sourceUrl)
	} catch {
		return
	}
	if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return
	return {
		title: book.title.trim(),
		author: book.author,
		sourceUrl: book.sourceUrl,
		bookKind: book.bookKind,
		providerName: book.providerName,
		category: book.category,
		wordCount: book.wordCount,
		score: book.score,
		rank: book.rank
	}
}

// 番茄等书源会把有声书混进搜索结果，其书页常已失效（404），按作者标注里的「主播」剔除。
function isAudiobook(book) {
	return /主播/.test(book.author || '')
}

// 搜索结果默认按书源顺序堆叠，会让精准匹配被无关书源淹没；按书名/作者与关键词的匹配度排序。
function searchRelevance(book, keyword) {
	const kw = keyword.toLowerCase()
	const title = (book.title || '').toLowerCase()
	const author = (book.author || '').toLowerCase()
	if (title === kw || author === kw) return 4
	if (title.includes(kw)) return 3
	if (author.includes(kw)) return 2
	return 0
}

class QingJuanClient {
	constructor(origin = 'http://127.0.0.1:19453') {
		this.origin = origin
		this.cache = new Map()
	}

	async request(path, body, signal) {
		const controller = new AbortController()
		const abort = () => controller.abort(signal.reason)
		const timeout = setTimeout(() => controller.abort(), 95_000).unref()
		signal?.addEventListener('abort', abort, { once: true })
		let response
		let data
		try {
			signal?.throwIfAborted()
			response = await fetch(`${this.origin}/api/v1${path}`, {
				...(body !== undefined && {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify(body)
				}),
				redirect: 'error',
				signal: controller.signal
			})
			data = await response.json().catch((error) => {
				if (controller.signal.aborted) throw error
				return null
			})
		} catch {
			signal?.throwIfAborted()
			const error = new Error(
				controller.signal.aborted ? '青卷请求超时，请重试' : '无法连接青卷本机服务，请启动青卷并选择「本机后端」'
			)
			error.retryable = true
			throw error
		} finally {
			clearTimeout(timeout)
			signal?.removeEventListener('abort', abort)
		}

		if (!response.ok) {
			const error = new Error(
				typeof data?.detail === 'string' ? data.detail : `青卷请求失败（HTTP ${response.status}）`
			)
			error.retryable = [429, 502, 503, 504].includes(response.status)
			throw error
		}
		if (!data) throw new Error('青卷返回的数据无法读取')
		return data
	}

	_cached(key, load) {
		const current = this.cache.get(key)
		if (current && current.expires > Date.now()) return current.value
		this.cache.delete(key)
		const entry = { expires: Date.now() + 5 * 60 * 1000, value: load() }
		this.cache.set(key, entry)
		if (this.cache.size > 100) this.cache.delete(this.cache.keys().next().value)
		entry.value.catch(() => {
			if (this.cache.get(key) === entry) this.cache.delete(key)
		})
		return entry.value
	}

	discoveryFeeds() {
		return this._cached('discovery', async () => {
			const { sites } = await this.request('/discovery/sites')
			return sites
				.filter(
					(site) => site.enabled && site.content === 'novel' && !site.requires_login && DISCOVERY_SITES.has(site.site)
				)
				.flatMap((site) =>
					site.channels.map((channel) => ({
						id: `${site.site}/${channel.key}`,
						label: `${channel.name} · ${site.site_name}`,
						group: channel.group === '分类' ? '分类' : channel.kind === 'recommend' ? '推荐' : '榜单'
					}))
				)
		})
	}

	async discover(feed, page) {
		if (
			typeof feed !== 'string' ||
			!/^[a-z][a-z0-9_]*\/[a-z][a-z0-9_]*$/.test(feed) ||
			!Number.isInteger(page) ||
			page < 1 ||
			page > 1000
		)
			throw new Error('无效的分类或页码')
		return this._cached(`feed:${feed}:${page}`, async () => {
			const [site, channel] = feed.split('/')
			const result = await this.request(`/discovery/sites/${site}/channels/${channel}?page=${page}&limit=100`)
			if (result.error) throw new Error(result.error)
			const books = result.items
				.map((item) =>
					toOnlineBook({
						title: item.title,
						author: item.author,
						sourceUrl: item.url,
						providerName: item.site_name,
						category: item.category,
						wordCount: item.word_count,
						score: item.score,
						rank: item.rank
					})
				)
				.filter(Boolean)
			return { books, hasMore: result.has_more === true && page < 1000 }
		})
	}

	search(keyword) {
		return this._cached(`search:${keyword}`, () => this._search(keyword))
	}

	async _search(keyword) {
		const responses = await Promise.allSettled(
			SEARCH_SOURCES.map(([source]) =>
				this.request('/builtin-sites/search', { sourceId: `source-builtin-${source}`, keyword, limit: 20 })
			)
		)
		const books = new Map()
		for (const [index, response] of responses.entries()) {
			if (response.status !== 'fulfilled' || !Array.isArray(response.value)) continue
			for (const book of response.value) {
				const result = toOnlineBook({ ...book, providerName: book?.providerName || SEARCH_SOURCES[index][1] })
				if (result && !isAudiobook(result)) books.set(result.sourceUrl, result)
			}
		}
		const failure = responses.find((response) => response.status === 'rejected')
		if (books.size === 0 && failure) throw failure.reason
		return [...books.values()].sort((a, b) => searchRelevance(b, keyword) - searchRelevance(a, keyword))
	}

	bookRequest(book) {
		return {
			sourceUrl: book.sourceUrl,
			bookKind: book.bookKind === '轻小说' ? '轻小说' : '长小说',
			language: '中文',
			title: book.title
		}
	}

	async catalog(book) {
		const result = await this.request('/books/preview', this.bookRequest(book))
		if (
			!Array.isArray(result.chapters) ||
			result.chapters.length === 0 ||
			result.chapters.some((chapter) => typeof chapter?.title !== 'string' || typeof chapter.url !== 'string')
		) {
			throw new Error('青卷未返回可用的章节目录')
		}
		return result
	}

	async chapter(book, index, chapterUrl, accessRestricted = false, signal) {
		const result = await this.request(
			'/books/preview/chapter',
			{
				book: this.bookRequest(book),
				chapterIndex: index + 1,
				expectedChapterUrl: chapterUrl
			},
			signal
		)
		if (result.chapter?.index !== index + 1) throw new Error('青卷返回的章节与目录不一致')
		const content = typeof result.content === 'string' ? result.content : ''
		const paragraphs = (
			Array.isArray(result.paragraphs) && result.paragraphs.length > 0 ? result.paragraphs : content.split(/\r?\n/)
		).filter((paragraph) => typeof paragraph === 'string' && paragraph.trim().length > 0)
		if (paragraphs.length === 0) throw new Error('青卷未返回本章正文')
		// 起点受限章节实测会用 HTTP 200 返回约百字的截断试读。
		const text = paragraphs.join('\n').trim()
		if (accessRestricted && text.length < 160 && /(?:\.{3}|…)$/.test(text)) {
			throw new Error('此书源只返回试读，请选择能提供本章正文的书源')
		}
		return paragraphs
	}
}

module.exports = { QingJuanClient, toOnlineBook }
