import * as assert from 'assert';
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { StorageManager } from '../storage/StorageManager';
import { WorkspaceManager } from '../workspace/WorkspaceManager';
import { LRUCache } from '../utils/LRUCache';
import { ReferenceItem, ReferenceGroup } from '../types/referenct';

/**
 * 性能测试
 * 
 * 这些测试验证工作区隔离实现的性能特性。
 */

suite('Performance Tests', () => {
	let context: vscode.ExtensionContext;
	let storageManager: StorageManager;
	let lruCache: LRUCache;

	setup(async function() {
		// 从测试环境获取扩展上下文
		const ext = vscode.extensions.getExtension('lirentech.file-ref-tags');
		if (!ext) {
			this.skip();
			return;
		}
		
		// 激活扩展以获取上下文
		await ext.activate();
		
		// 创建用于测试的模拟上下文
		const testStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-performance'));
		const testGlobalStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-performance-global'));
		
		context = {
			storageUri: testStorageUri,
			globalStorageUri: testGlobalStorageUri,
		} as any;

		storageManager = new StorageManager(context);
		lruCache = new LRUCache(5);

		// 清理测试存储目录
		if (fs.existsSync(testStorageUri.fsPath)) {
			await fs.promises.rm(testStorageUri.fsPath, { recursive: true, force: true });
		}
	});

	teardown(async () => {
		// 清理测试存储目录
		const testStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-performance'));
		if (fs.existsSync(testStorageUri.fsPath)) {
			await fs.promises.rm(testStorageUri.fsPath, { recursive: true, force: true });
		}
	});

	test('加载大量引用的性能 (需求 7.1)', async () => {
		const workspaceId = 'perf-test-large-refs';
		const referenceCount = 1000;

		// 生成大量引用数据
		const references: ReferenceItem[] = [];
		for (let i = 0; i < referenceCount; i++) {
			references.push({
				id: `ref-${i}`,
				type: 'file',
				title: `Reference ${i}`,
				filePath: `/path/to/file${i}.ts`,
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString()
			});
		}

		// 保存数据
		await storageManager.saveWorkspaceData(workspaceId, {
			references,
			groups: []
		});

		// 测试加载性能
		const startTime = Date.now();
		const loadedData = await storageManager.loadWorkspaceData(workspaceId);
		const loadTime = Date.now() - startTime;

		// 验证加载时间在 100ms 内（需求 7.1）
		assert.ok(loadTime < 100, `加载时间 ${loadTime}ms 超过了 100ms 的要求`);
		assert.strictEqual(loadedData.references.length, referenceCount);
	});

	test('频繁切换工作区的性能 (需求 7.1)', async () => {
		const workspaceCount = 5;
		const workspaceIds: string[] = [];

		// 创建多个工作区的数据
		for (let i = 0; i < workspaceCount; i++) {
			const workspaceId = `perf-test-workspace-${i}`;
			workspaceIds.push(workspaceId);

			const references: ReferenceItem[] = [];
			for (let j = 0; j < 100; j++) {
				references.push({
					id: `ref-${i}-${j}`,
					type: 'file',
					title: `Reference ${j} in workspace ${i}`,
					filePath: `/path/to/file${j}.ts`,
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString()
				});
			}

			await storageManager.saveWorkspaceData(workspaceId, {
				references,
				groups: []
			});
		}

		// 测试频繁切换工作区的性能
		const switchCount = 20;
		const startTime = Date.now();

		for (let i = 0; i < switchCount; i++) {
			const workspaceId = workspaceIds[i % workspaceCount];
			
			// 模拟工作区切换：加载数据
			const data = await storageManager.loadWorkspaceData(workspaceId);
			
			// 验证数据正确性
			assert.strictEqual(data.references.length, 100);
		}

		const totalTime = Date.now() - startTime;
		const avgSwitchTime = totalTime / switchCount;

		// 验证平均切换时间在合理范围内（每次切换应该在 100ms 内）
		assert.ok(avgSwitchTime < 100, `平均切换时间 ${avgSwitchTime}ms 超过了 100ms 的要求`);
	});

	test('LRU 缓存管理的有效性 (需求 7.3)', () => {
		const cache = new LRUCache(3); // 最多缓存 3 个工作区

		// 添加 3 个工作区的数据
		cache.set('workspace-1', [{ id: 'ref-1', type: 'file', title: 'Ref 1', createdAt: '', updatedAt: '' }], []);
		cache.set('workspace-2', [{ id: 'ref-2', type: 'file', title: 'Ref 2', createdAt: '', updatedAt: '' }], []);
		cache.set('workspace-3', [{ id: 'ref-3', type: 'file', title: 'Ref 3', createdAt: '', updatedAt: '' }], []);

		// 验证缓存大小
		assert.strictEqual(cache.size(), 3);

		// 添加第 4 个工作区，应该驱逐最久未使用的（workspace-1）
		cache.set('workspace-4', [{ id: 'ref-4', type: 'file', title: 'Ref 4', createdAt: '', updatedAt: '' }], []);

		// 验证缓存大小仍然是 3
		assert.strictEqual(cache.size(), 3);

		// 验证 workspace-1 已被驱逐
		assert.strictEqual(cache.has('workspace-1'), false);

		// 验证其他工作区仍在缓存中
		assert.strictEqual(cache.has('workspace-2'), true);
		assert.strictEqual(cache.has('workspace-3'), true);
		assert.strictEqual(cache.has('workspace-4'), true);
	});

	test('LRU 缓存访问顺序更新', () => {
		const cache = new LRUCache(3);

		// 添加 3 个工作区
		cache.set('workspace-1', [{ id: 'ref-1', type: 'file', title: 'Ref 1', createdAt: '', updatedAt: '' }], []);
		cache.set('workspace-2', [{ id: 'ref-2', type: 'file', title: 'Ref 2', createdAt: '', updatedAt: '' }], []);
		cache.set('workspace-3', [{ id: 'ref-3', type: 'file', title: 'Ref 3', createdAt: '', updatedAt: '' }], []);

		// 访问 workspace-1，使其成为最近使用的
		cache.get('workspace-1');

		// 添加第 4 个工作区，应该驱逐 workspace-2（现在是最久未使用的）
		cache.set('workspace-4', [{ id: 'ref-4', type: 'file', title: 'Ref 4', createdAt: '', updatedAt: '' }], []);

		// 验证 workspace-2 已被驱逐
		assert.strictEqual(cache.has('workspace-2'), false);

		// 验证 workspace-1 仍在缓存中（因为最近被访问）
		assert.strictEqual(cache.has('workspace-1'), true);
		assert.strictEqual(cache.has('workspace-3'), true);
		assert.strictEqual(cache.has('workspace-4'), true);
	});

	test('批量写入性能测试', async () => {
		const workspaceId = 'perf-test-batch-write';
		const writeCount = 100;

		// 测试批量写入的性能
		const startTime = Date.now();

		for (let i = 0; i < writeCount; i++) {
			const references: ReferenceItem[] = [{
				id: `ref-${i}`,
				type: 'file',
				title: `Reference ${i}`,
				filePath: `/path/to/file${i}.ts`,
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString()
			}];

			await storageManager.saveWorkspaceData(workspaceId, {
				references,
				groups: []
			});
		}

		const totalTime = Date.now() - startTime;
		const avgWriteTime = totalTime / writeCount;

		// 验证平均写入时间在合理范围内
		// 注意：这个测试主要验证写入不会阻塞太久
		assert.ok(avgWriteTime < 50, `平均写入时间 ${avgWriteTime}ms 超过了 50ms`);
	});

	test('缓存清理功能', () => {
		const cache = new LRUCache(5);

		// 添加多个工作区
		cache.set('workspace-1', [{ id: 'ref-1', type: 'file', title: 'Ref 1', createdAt: '', updatedAt: '' }], []);
		cache.set('workspace-2', [{ id: 'ref-2', type: 'file', title: 'Ref 2', createdAt: '', updatedAt: '' }], []);
		cache.set('workspace-3', [{ id: 'ref-3', type: 'file', title: 'Ref 3', createdAt: '', updatedAt: '' }], []);

		assert.strictEqual(cache.size(), 3);

		// 清理特定工作区
		cache.delete('workspace-2');
		assert.strictEqual(cache.size(), 2);
		assert.strictEqual(cache.has('workspace-2'), false);

		// 清空所有缓存
		cache.clear();
		assert.strictEqual(cache.size(), 0);
		assert.strictEqual(cache.has('workspace-1'), false);
		assert.strictEqual(cache.has('workspace-3'), false);
	});
});
