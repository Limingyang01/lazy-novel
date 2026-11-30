const SEARCH_SOURCES = [
	['biqvge', '笔趣阁'],
	['quark', '夸克／书旗'],
	['fanqie', '番茄小说'],
	['qidian', '起点中文网']
]

class QingJuanClient {
	constructor(origin = 'http://127.0.0.1:19453') {
		this.origin = origin
	}

	async request(path, body) {
		let response
		try {
			response = await fetch(`${this.origin}/api/v1${path}`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body),
				redirect: 'error',
				signal: AbortSignal.timeout(95000)
			})
		} catch (error) {
			throw new Error(
				error.name === 'TimeoutError' ? '青卷请求超时，请重试' : '无法连接青卷本机服务，请启动青卷并选择「本机后端」'
			)
		}

		const data = await response.json().catch(() => null)
		if (!response.ok) {
			throw new Error(typeof data?.detail === 'string' ? data.detail : `青卷请求失败（HTTP ${response.status}）`)
		}
		if (!data) throw new Error('青卷返回的数据无法读取')
		return data
	}

	async search(keyword) {
		const responses = await Promise.allSettled(
			SEARCH_SOURCES.map(([source]) =>
				this.request('/builtin-sites/search', { sourceId: `source-builtin-${source}`, keyword, limit: 8 })
			)
		)
		const books = new Map()
		for (const [index, response] of responses.entries()) {
			if (response.status !== 'fulfilled' || !Array.isArray(response.value)) continue
			for (const book of response.value) {
				if (
					typeof book?.title === 'string' &&
					typeof book.sourceUrl === 'string' &&
					/^https?:\/\//i.test(book.sourceUrl) &&
					book.bookKind !== '漫画'
				) {
					books.set(book.sourceUrl, {
						title: book.title,
						author: book.author,
						sourceUrl: book.sourceUrl,
						bookKind: book.bookKind,
						providerName: book.providerName || SEARCH_SOURCES[index][1]
					})
				}
			}
		}
		const failure = responses.find((response) => response.status === 'rejected')
		if (books.size === 0 && failure) throw failure.reason
		return [...books.values()]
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

	async chapter(book, index, chapterUrl, accessRestricted = false) {
		const result = await this.request('/books/preview/chapter', {
			book: this.bookRequest(book),
			chapterIndex: index + 1,
			expectedChapterUrl: chapterUrl
		})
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

module.exports = { QingJuanClient }
