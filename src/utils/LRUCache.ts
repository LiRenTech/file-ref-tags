import { ReferenceItem, ReferenceGroup } from '../types/referenct';
import { ErrorHandler } from './ErrorHandler';

/**
 * 工作区数据结构
 */
export interface WorkspaceCacheData {
	references: ReferenceItem[];
	groups: ReferenceGroup[];
	lastAccessed: number;
}

/**
 * LRU (Least Recently Used) 缓存类
 * 用于管理多个工作区的数据，限制内存使用
 */
export class LRUCache {
	private cache: Map<string, WorkspaceCacheData> = new Map();
	private maxSize: number;

	/**
	 * @param maxSize 缓存的最大工作区数量，默认为 5
	 */
	constructor(maxSize: number = 5) {
		this.maxSize = maxSize;
		ErrorHandler.logInfo('LRUCache initialized', { maxSize });
	}

	/**
	 * 获取工作区数据
	 * @param key 工作区标识符
	 * @returns 工作区数据，如果不存在则返回 undefined
	 */
	get(key: string): WorkspaceCacheData | undefined {
		const data = this.cache.get(key);
		if (data) {
			// 更新访问时间
			data.lastAccessed = Date.now();
			// 将该项移到 Map 的末尾（最近使用）
			this.cache.delete(key);
			this.cache.set(key, data);
			ErrorHandler.logInfo('LRUCache hit', { key, cacheSize: this.cache.size });
		} else {
			ErrorHandler.logInfo('LRUCache miss', { key, cacheSize: this.cache.size });
		}
		return data;
	}

	/**
	 * 设置工作区数据
	 * @param key 工作区标识符
	 * @param references 引用列表
	 * @param groups 分组列表
	 */
	set(key: string, references: ReferenceItem[], groups: ReferenceGroup[]): void {
		// 如果已存在，先删除旧的
		if (this.cache.has(key)) {
			this.cache.delete(key);
		}

		// 如果缓存已满，删除最久未使用的项
		if (this.cache.size >= this.maxSize) {
			this.evictLRU();
		}

		// 添加新项
		const data: WorkspaceCacheData = {
			references,
			groups,
			lastAccessed: Date.now()
		};
		this.cache.set(key, data);
		ErrorHandler.logInfo('LRUCache set', { key, cacheSize: this.cache.size });
	}

	/**
	 * 检查缓存中是否存在指定的工作区
	 * @param key 工作区标识符
	 * @returns 是否存在
	 */
	has(key: string): boolean {
		return this.cache.has(key);
	}

	/**
	 * 删除指定工作区的缓存
	 * @param key 工作区标识符
	 * @returns 是否成功删除
	 */
	delete(key: string): boolean {
		const result = this.cache.delete(key);
		if (result) {
			ErrorHandler.logInfo('LRUCache delete', { key, cacheSize: this.cache.size });
		}
		return result;
	}

	/**
	 * 清空所有缓存
	 */
	clear(): void {
		this.cache.clear();
		ErrorHandler.logInfo('LRUCache cleared');
	}

	/**
	 * 获取缓存大小
	 * @returns 当前缓存的工作区数量
	 */
	size(): number {
		return this.cache.size;
	}

	/**
	 * 驱逐最久未使用的项
	 */
	private evictLRU(): void {
		// Map 的迭代顺序是插入顺序，第一个元素是最久未使用的
		const firstKey = this.cache.keys().next().value;
		if (firstKey !== undefined) {
			this.cache.delete(firstKey);
			ErrorHandler.logInfo('LRUCache evicted', { key: firstKey, cacheSize: this.cache.size });
		}
	}

	/**
	 * 获取所有缓存的工作区标识符
	 * @returns 工作区标识符数组
	 */
	keys(): string[] {
		return Array.from(this.cache.keys());
	}
}
