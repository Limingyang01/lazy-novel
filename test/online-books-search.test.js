const assert = require('node:assert/strict')
const { createServer } = require('node:http')

// 搜索结果相关度排序与有声书过滤的单元测试。
// 用独立 mock 服务按书源返回不同结果，复现「精准结果被夸克淹没」「混入 404 有声书」两类问题。
suite('青卷搜索相关度与过滤', () => {
	let server
	let client
	const targetUrl = 'https://fanqienovel.com/page/7510456553200176152'
	const audioUrl = 'https://fanqienovel.com/page/7616110006294809662'
	const quarkUrl = 'https://www.shuqi.com/book/8916150.html'
	const qidianUrl = 'https://www.qidian.com/book/3683163/'

	const target = {
		title: '族谱除名后：案首！解元！状元！',
		author: '季如兰',
		sourceUrl: targetUrl,
		providerName: '番茄小说',
		bookKind: '长小说'
	}
	const audiobook = {
		title: '被扫地出门后，纨绔竟成状元了？',
		author: '季如兰（主播：悠然有声）',
		sourceUrl: audioUrl,
		providerName: '番茄小说',
		bookKind: '长小说'
	}

	setup(async () => {
		server = createServer(async (request, response) => {
			const chunks = []
			for await (const chunk of request) chunks.push(chunk)
			const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}
			response.setHeader('Content-Type', 'application/json')
			if (!request.url.endsWith('/builtin-sites/search')) {
				response.writeHead(404).end('{}')
				return
			}
			// 夸克总返回无关热门书且排在书源顺序前面；番茄返回精准目标与一条有声书。
			const bySource = {
				'source-builtin-quark': [
					{ title: '权力巅峰', author: '任风萧', sourceUrl: quarkUrl, providerName: '夸克／书旗', bookKind: '长小说' }
				],
				'source-builtin-fanqie': [target, audiobook],
				'source-builtin-qidian': [
					{ title: '寒门状元', author: '天子', sourceUrl: qidianUrl, providerName: '起点中文网', bookKind: '长小说' }
				],
				'source-builtin-biqvge': []
			}
			response.end(JSON.stringify(bySource[body.sourceId] || []))
		})
		await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
		const { QingJuanClient } = require('../online-books')
		client = new QingJuanClient(`http://127.0.0.1:${server.address().port}`)
	})

	teardown(async () => {
		if (server) await new Promise((resolve) => server.close(resolve))
	})

	test('按作者搜索时作者精确匹配的书排在最前', async () => {
		const books = await client.search('季如兰')
		assert.equal(books[0].sourceUrl, targetUrl)
	})

	test('按书名关键词搜索时标题包含匹配优先于书源顺序', async () => {
		const books = await client.search('族谱除名')
		assert.equal(books[0].sourceUrl, targetUrl)
	})

	test('搜索结果过滤掉作者含「主播」的有声书', async () => {
		const books = await client.search('季如兰')
		assert.ok(books.every((book) => !/主播/.test(book.author || '')))
		assert.ok(!books.some((book) => book.sourceUrl === audioUrl))
	})
})
