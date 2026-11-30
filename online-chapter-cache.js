const { randomUUID } = require('node:crypto')
const { mkdir, readdir, readFile, rename, rm, writeFile } = require('node:fs/promises')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')

class OnlineChapterCache {
	constructor(directory, fetchChapter, onProgress = () => {}) {
		this.directory = path.resolve(directory)
		this.fetchChapter = fetchChapter
		this.onProgress = onProgress
		this.tasks = new Map()
	}

	_bookDirectory(file) {
		if (typeof file.id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(file.id)) {
			throw new Error('无效的在线书籍 ID')
		}
		const directory = path.resolve(this.directory, file.id)
		if (path.dirname(directory) !== this.directory) throw new Error('无效的在线书籍缓存目录')
		return directory
	}

	track(file) {
		if (this.closed || this.tasks.has(file.id)) return
		const task = {
			file,
			directory: this._bookDirectory(file),
			controller: new AbortController(),
			pending: new Map(),
			cached: new Set(),
			unavailable: new Set(),
			start: (file.lastChapter ?? -1) + 1,
			cursor: 0
		}
		this.tasks.set(file.id, task)
		task.ready = this._scan(task)
		void this._fill()
	}

	async _scan(task) {
		try {
			await mkdir(task.directory, { recursive: true })
			for (const name of await readdir(task.directory)) {
				const match = /^(\d+)\.json$/.exec(name)
				if (match && Number(match[1]) < task.file.chapters.length) task.cached.add(Number(match[1]))
			}
		} catch {
			task.diskError = true
		}
		this._notify(task)
	}

	prefer(file) {
		this.preferred = file.id
	}

	progress(file) {
		const task = this.tasks.get(file.id)
		return {
			cached: task?.cached.size ?? 0,
			total: file.chapters.length,
			unavailable: task?.unavailable.size ?? 0,
			paused: !!task?.paused,
			diskError: !!task?.diskError
		}
	}

	_notify(task) {
		if (!task.controller.signal.aborted) this.onProgress(task.file.id, this.progress(task.file))
	}

	async read(file, index) {
		const task = this.tasks.get(file.id)
		if (!task) throw new Error('这本在线书籍已从列表移除')
		if (!Number.isInteger(index) || index < 0 || index >= file.chapters.length) throw new Error('章节不存在')
		if (!task.pending.has(index)) {
			task.pending.set(
				index,
				this._read(task, index).finally(() => task.pending.delete(index))
			)
		}
		return task.pending.get(index)
	}

	async _read(task, index) {
		const signal = task.controller.signal
		await task.ready
		signal.throwIfAborted()
		const target = path.join(task.directory, index + '.json')
		try {
			const paragraphs = JSON.parse(await readFile(target, { encoding: 'utf8', signal }))
			if (Array.isArray(paragraphs) && paragraphs.length && paragraphs.every((text) => typeof text === 'string')) {
				task.cached.add(index)
				task.unavailable.delete(index)
				return paragraphs
			}
		} catch {
			signal.throwIfAborted()
		}
		task.cached.delete(index)
		const paragraphs = await this.fetchChapter(task.file, index, signal)
		signal.throwIfAborted()
		if (!task.diskError) {
			const temporary = target + '.' + randomUUID() + '.part'
			try {
				await writeFile(temporary, JSON.stringify(paragraphs), { encoding: 'utf8', signal })
				signal.throwIfAborted()
				await rename(temporary, target)
				task.cached.add(index)
			} catch {
				await rm(temporary, { force: true }).catch(() => {})
				signal.throwIfAborted()
				task.diskError = true
			}
		}
		task.unavailable.delete(index)
		this._notify(task)
		return paragraphs
	}

	_nextTask() {
		const eligible = (task) => task && !task.diskError && task.cursor < task.file.chapters.length
		const preferred = this.tasks.get(this.preferred)
		return eligible(preferred) ? preferred : [...this.tasks.values()].find(eligible)
	}

	async _fill() {
		if (this.closed || this.filling || this.retryTimer) return
		this.filling = true
		try {
			let task
			while (!this.closed && (task = this._nextTask())) {
				await task.ready
				if (task.diskError || task.controller.signal.aborted) continue
				const index = (task.start + task.cursor) % task.file.chapters.length
				if (task.cached.has(index)) {
					task.cursor++
					continue
				}
				task.paused = false
				try {
					await this.read(task.file, index)
				} catch (error) {
					if (task.controller.signal.aborted) continue
					if (error.retryable) {
						task.paused = true
						this._notify(task)
						this.retryTimer = setTimeout(() => {
							this.retryTimer = undefined
							void this._fill()
						}, 30_000).unref()
						break
					}
					task.unavailable.add(index)
					this._notify(task)
				}
				task.cursor++
				await delay(150, undefined, { ref: false })
			}
		} finally {
			this.filling = false
		}
	}

	async remove(file) {
		const directory = this._bookDirectory(file)
		const task = this.tasks.get(file.id)
		if (task) {
			this.tasks.delete(file.id)
			task.controller.abort()
			await Promise.allSettled([task.ready, ...task.pending.values()])
		}
		await rm(directory, { recursive: true, force: true })
	}

	dispose() {
		this.closed = true
		clearTimeout(this.retryTimer)
		for (const task of this.tasks.values()) task.controller.abort()
		this.tasks.clear()
	}
}

module.exports = { OnlineChapterCache }
