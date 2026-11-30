/* global document, window */

// Rendered inside the sidebar Webview, with its own navigation and scroll state.
function initOnlineBooksView(vscode, selectedUrl) {
	const tab = document.getElementById('online-books-tab')
	const panel = document.getElementById('online-books-panel')
	const form = document.getElementById('online-books-form')
	const query = document.getElementById('online-books-query')
	const feedSelect = document.getElementById('online-books-feed')
	const status = document.getElementById('online-books-status')
	const retry = document.getElementById('online-books-retry')
	const viewport = document.getElementById('online-books-viewport')
	const results = document.getElementById('online-books-results')
	const state = {
		open: false,
		mode: 'browse',
		query: '',
		keyword: '',
		feed: '',
		feeds: [],
		books: [],
		page: 0,
		hasMore: false,
		scroll: 0,
		sidebarScroll: 0,
		...vscode.getState()?.onlineBooks
	}
	const rowHeight = 64
	const overscan = 4
	const topics = [
		{ id: 'topic/系统', label: '系统文', group: '题材' },
		{ id: 'topic/重生', label: '重生', group: '题材' },
		{ id: 'topic/影视穿越', label: '影视穿越', group: '题材' }
	]
	const generation = Date.now()
	let sequence = 0
	let loadingFeeds
	let loadingBooks
	let feedsError = ''
	let booksError = ''
	let openingBook
	let openError = ''
	let saveTimer
	let visibleRange = ''

	function save() {
		clearTimeout(saveTimer)
		state.sidebarScroll = window.scrollY
		vscode.setState({ ...vscode.getState(), onlineBooks: state })
	}

	function saveScroll() {
		clearTimeout(saveTimer)
		saveTimer = setTimeout(save, 120)
	}

	function send(kind, fields = {}) {
		const id = generation + ':' + ++sequence
		vscode.postMessage({ command: 'requestOnlineBooks', kind, id, ...fields })
		return id
	}

	function updateStatus() {
		if (openError) status.textContent = openError
		else if (openingBook) status.textContent = '正在打开书籍…'
		else if (booksError) status.textContent = booksError
		else if (loadingBooks) status.textContent = state.books.length ? '正在加载更多…' : '正在找书…'
		else if (state.books.length)
			status.textContent = '已加载 ' + state.books.length + ' 本' + (state.hasMore ? ' · 往下滚动加载更多' : '')
		else if (feedsError && state.mode === 'browse') status.textContent = feedsError
		else if (loadingFeeds && state.mode === 'browse') status.textContent = '正在加载分类…'
		else if (state.page) status.textContent = state.mode === 'search' ? '没有找到匹配的书籍' : '这个分类暂无书籍'
		else status.textContent = '选择分类，或按书名、作者和关键词搜索'
		retry.hidden = !(booksError || feedsError || openError)
	}

	function renderFeeds() {
		feedSelect.length = 1
		const availableFeeds = [...state.feeds, ...topics]
		for (const group of ['推荐', '分类', '题材', '榜单']) {
			const options = document.createElement('optgroup')
			options.label = group
			for (const feed of availableFeeds) {
				if (feed.group !== group) continue
				const option = document.createElement('option')
				option.value = feed.id
				option.textContent = feed.label
				options.append(option)
			}
			if (options.children.length) feedSelect.append(options)
		}
		feedSelect.value = state.feed
	}

	function loadFeeds() {
		if (state.feeds.length || loadingFeeds) return
		feedsError = ''
		loadingFeeds = send('feeds')
		updateStatus()
	}

	function loadBooks() {
		if (loadingBooks || (state.mode === 'browse' && !state.feed)) return
		const page = state.page + 1
		booksError = ''
		loadingBooks = { id: send(state.mode, { keyword: state.keyword, feed: state.feed, page }), page }
		updateStatus()
	}

	function nextPageIfNearEnd() {
		if (
			state.open &&
			state.hasMore &&
			!booksError &&
			viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= rowHeight * 3
		)
			loadBooks()
	}

	function openBook(book) {
		openingBook = book
		openError = ''
		updateStatus()
		save()
		vscode.postMessage({ command: 'openOnlineBook', book })
	}

	function renderRows() {
		viewport.hidden = state.books.length === 0
		results.style.height = state.books.length * rowHeight + 'px'
		if (!state.open || !state.books.length) return
		const first = Math.max(0, Math.floor(viewport.scrollTop / rowHeight) - overscan)
		const last = Math.min(
			state.books.length,
			Math.ceil((viewport.scrollTop + viewport.clientHeight) / rowHeight) + overscan
		)
		const range = first + ':' + last
		if (range === visibleRange) return
		visibleRange = range
		results.replaceChildren()
		for (let index = first; index < last; index++) {
			const book = state.books[index]
			const button = document.createElement('button')
			button.type = 'button'
			button.className = 'online-book-row'
			button.style.top = index * rowHeight + 'px'
			button.style.height = rowHeight - 4 + 'px'
			if (book.sourceUrl === selectedUrl) button.setAttribute('aria-current', 'true')
			const title = document.createElement('strong')
			title.textContent = book.title
			title.title = book.title
			const source = document.createElement('span')
			source.textContent = [book.author, book.providerName].filter(Boolean).join(' · ')
			const details = document.createElement('span')
			const words = /^\d+$/.test(book.wordCount)
				? Number(book.wordCount).toLocaleString('zh-CN') + ' 字'
				: book.wordCount
			details.textContent = [
				book.category,
				words,
				book.score && book.score !== '0' ? book.score : '',
				book.rank ? '榜单第 ' + book.rank + ' 名' : ''
			]
				.filter(Boolean)
				.join(' · ')
			details.title = details.textContent
			button.append(title, source, details)
			button.addEventListener('click', () => openBook(book))
			results.append(button)
		}
	}

	function resetBooks(mode) {
		state.mode = mode
		state.books = []
		state.page = 0
		state.hasMore = false
		state.scroll = 0
		loadingBooks = undefined
		openingBook = undefined
		openError = ''
		visibleRange = ''
		viewport.scrollTop = 0
		renderRows()
		save()
		loadBooks()
	}

	function showPanel() {
		panel.hidden = !state.open
		tab.setAttribute('aria-expanded', String(state.open))
		if (!state.open) return
		renderRows()
		viewport.scrollTop = state.scroll
		renderRows()
		loadFeeds()
		if (state.page === 0 && (state.mode === 'search' || state.feed)) loadBooks()
		updateStatus()
	}

	tab.addEventListener('click', () => {
		state.open = !state.open
		showPanel()
		save()
	})
	query.value = state.query
	query.addEventListener('input', () => {
		state.query = query.value
		save()
	})
	form.addEventListener('submit', (event) => {
		event.preventDefault()
		const keyword = query.value.trim()
		if (!keyword) return
		state.query = query.value
		state.keyword = keyword
		state.feed = ''
		feedSelect.value = ''
		resetBooks('search')
	})
	feedSelect.addEventListener('change', () => {
		if (!feedSelect.value) {
			feedSelect.value = state.feed
			return
		}
		state.feed = feedSelect.value
		if (topics.some((topic) => topic.id === state.feed)) {
			state.keyword = state.feed.split('/')[1]
			resetBooks('search')
		} else {
			resetBooks('browse')
		}
	})
	retry.addEventListener('click', () => {
		if (openError && openingBook) {
			openBook(openingBook)
			return
		}
		if (feedsError) loadFeeds()
		if (booksError) loadBooks()
	})
	viewport.addEventListener('scroll', () => {
		state.scroll = viewport.scrollTop
		renderRows()
		nextPageIfNearEnd()
		saveScroll()
	})
	window.addEventListener('resize', renderRows)
	window.addEventListener('scroll', saveScroll)
	document.addEventListener('visibilitychange', () => {
		if (document.hidden) save()
	})

	window.addEventListener('message', ({ data: message }) => {
		if (message.command === 'onlineBookError') {
			if (!openingBook || message.sourceUrl !== openingBook.sourceUrl) return
			openError = message.error
			updateStatus()
			return
		}
		if (message.command !== 'onlineBooksResponse') return
		if (message.id === loadingFeeds) {
			loadingFeeds = undefined
			feedsError = message.error || ''
			if (message.result) {
				state.feeds = message.result
				if (state.mode === 'browse' && !state.feed) {
					state.feed = (state.feeds.find((feed) => feed.id === 'biqvge/recommend_home') || state.feeds[0])?.id || ''
				}
				renderFeeds()
				save()
				if (state.open && state.mode === 'browse' && state.page === 0) loadBooks()
			}
		} else if (message.id === loadingBooks?.id) {
			const { page } = loadingBooks
			loadingBooks = undefined
			booksError = message.error || ''
			if (message.result) {
				const seen = new Set(state.books.map((book) => book.sourceUrl))
				const additions = message.result.books.filter((book) => {
					if (seen.has(book.sourceUrl)) return false
					seen.add(book.sourceUrl)
					return true
				})
				state.books.push(...additions)
				state.page = page
				state.hasMore = message.result.hasMore && additions.length > 0
				renderRows()
				save()
				nextPageIfNearEnd()
			}
		}
		updateStatus()
	})

	renderFeeds()
	showPanel()
	if (state.sidebarScroll) window.requestAnimationFrame(() => window.scrollTo(0, state.sidebarScroll))
}

module.exports = { initOnlineBooksView }
