import * as assert from 'assert';
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { StorageManager } from '../storage/StorageManager';

/**
 * StorageManager 的单元测试
 * 
 * 这些测试验证特定示例和边缘情况。
 */
suite('StorageManager Unit Tests', () => {
	let context: vscode.ExtensionContext;
	let storageManager: StorageManager;
	let testWorkspaceId: string;

	setup(async function() {
		// 从测试环境获取扩展上下文
		const ext = vscode.extensions.getExtension('lirentech.file-ref-tags');
		if (!ext) {
			this.skip();
			return;
		}

		// 激活扩展以获取上下文
		await ext.activate();

		// 创建模拟上下文用于测试
		const testStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-storage-unit'));
		const testGlobalStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-global-storage-unit'));
		
		context = {
			storageUri: testStorageUri,
			globalStorageUri: testGlobalStorageUri,
		} as any;

		storageManager = new StorageManager(context);
		testWorkspaceId = 'test-workspace-unit';

		// 清理测试存储目录
		const storagePath = storageManager.getWorkspaceStoragePath(testWorkspaceId);
		const storageDir = path.dirname(storagePath);
		if (fs.existsSync(storageDir)) {
			await fs.promises.rm(storageDir, { recursive: true, force: true });
		}
	});

	teardown(async () => {
		// 清理测试存储目录
		if (testWorkspaceId) {
			const storagePath = storageManager.getWorkspaceStoragePath(testWorkspaceId);
			const storageDir = path.dirname(storagePath);
			if (fs.existsSync(storageDir)) {
				await fs.promises.rm(storageDir, { recursive: true, force: true });
			}
		}
	});

	/**
	 * 测试: 存储路径生成的正确性
	 */
	test('应该为工作区生成正确的存储路径', () => {
		const storagePath = storageManager.getWorkspaceStoragePath(testWorkspaceId);
		
		// 路径应包含工作区 ID
		assert.strictEqual(
			storagePath.includes(testWorkspaceId),
			true,
			'存储路径应包含工作区 ID'
		);

		// 路径应以 references.json 结尾
		assert.strictEqual(
			storagePath.endsWith('references.json'),
			true,
			'存储路径应以 references.json 结尾'
		);

		// 路径应包含 'workspaces' 目录
		assert.strictEqual(
			storagePath.includes(path.join('workspaces')),
			true,
			'存储路径应包含 workspaces 目录'
		);
	});

	/**
	 * 测试: 全局存储路径生成
	 */
	test('应该生成正确的全局存储路径', () => {
		const globalPath = storageManager.getGlobalStoragePath();
		
		// 路径应以 references.json 结尾
		assert.strictEqual(
			globalPath.endsWith('references.json'),
			true,
			'全局存储路径应以 references.json 结尾'
		);

		// 路径不应包含 'workspaces' 目录
		assert.strictEqual(
			globalPath.includes(path.join('workspaces')),
			false,
			'全局存储路径不应包含 workspaces 目录'
		);
	});

	/**
	 * 测试: 文件不存在时返回空数据
	 */
	test('文件不存在时应该返回空数据', async () => {
		const nonExistentWorkspaceId = 'non-existent-' + Date.now();
		const data = await storageManager.loadWorkspaceData(nonExistentWorkspaceId);
		
		assert.strictEqual(data.references.length, 0, '应该返回空引用');
		assert.strictEqual(data.groups.length, 0, '应该返回空分组');
	});

	/**
	 * 测试: 保存和加载数据
	 */
	test('应该正确保存和加载数据', async () => {
		const testData = {
			references: [
				{
					id: 'ref-1',
					type: 'file' as const,
					title: 'Test File',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				}
			],
			groups: [
				{
					id: 'group-1',
					name: 'Test Group',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				}
			]
		};

		// 保存数据
		await storageManager.saveWorkspaceData(testWorkspaceId, testData);

		// 加载数据
		const loadedData = await storageManager.loadWorkspaceData(testWorkspaceId);

		// 验证
		assert.strictEqual(loadedData.references.length, 1, '应该加载 1 个引用');
		assert.strictEqual(loadedData.references[0].id, 'ref-1', '引用 ID 应该匹配');
		assert.strictEqual(loadedData.groups.length, 1, '应该加载 1 个分组');
		assert.strictEqual(loadedData.groups[0].id, 'group-1', '分组 ID 应该匹配');
	});

	/**
	 * 测试: 备份文件的创建
	 */
	test('保存时应该创建备份文件', async () => {
		const testData = {
			references: [{
				id: 'ref-1',
				type: 'file' as const,
				title: 'Test',
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
			}],
			groups: []
		};

		// 第一次保存 - 还没有备份
		await storageManager.saveWorkspaceData(testWorkspaceId, testData);

		// 第二次保存 - 应该创建备份
		await storageManager.saveWorkspaceData(testWorkspaceId, testData);

		const storagePath = storageManager.getWorkspaceStoragePath(testWorkspaceId);
		const backupPath = `${storagePath}.backup`;

		// 验证备份存在
		assert.strictEqual(
			fs.existsSync(backupPath),
			true,
			'第二次保存后备份文件应该存在'
		);
	});

	/**
	 * 测试: 备份文件的恢复
	 */
	test('主文件损坏时应该从备份恢复', async () => {
		const testData = {
			references: [{
				id: 'ref-1',
				type: 'file' as const,
				title: 'Test',
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
			}],
			groups: []
		};

		// 保存数据两次以创建备份
		await storageManager.saveWorkspaceData(testWorkspaceId, testData);
		await storageManager.saveWorkspaceData(testWorkspaceId, testData);

		const storagePath = storageManager.getWorkspaceStoragePath(testWorkspaceId);

		// 损坏主文件
		await fs.promises.writeFile(storagePath, 'CORRUPTED', 'utf8');

		// 加载应该从备份恢复
		const loadedData = await storageManager.loadWorkspaceData(testWorkspaceId);

		assert.strictEqual(loadedData.references.length, 1, '应该从备份恢复 1 个引用');
		assert.strictEqual(loadedData.references[0].id, 'ref-1', '引用 ID 应该匹配');
	});

	/**
	 * 测试: 全局存储模式（无工作区）
	 */
	test('应该处理全局存储模式（无工作区）', async () => {
		const testData = {
			references: [{
				id: 'global-ref-1',
				type: 'comment' as const,
				title: 'Global Comment',
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
			}],
			groups: []
		};

		// 保存到全局存储（null 工作区 ID）
		await storageManager.saveWorkspaceData(null, testData);

		// 从全局存储加载
		const loadedData = await storageManager.loadWorkspaceData(null);

		assert.strictEqual(loadedData.references.length, 1, '应该从全局存储加载 1 个引用');
		assert.strictEqual(loadedData.references[0].id, 'global-ref-1', '引用 ID 应该匹配');

		// 清理全局存储
		const globalPath = storageManager.getGlobalStoragePath();
		if (fs.existsSync(globalPath)) {
			await fs.promises.unlink(globalPath);
		}
		const backupPath = `${globalPath}.backup`;
		if (fs.existsSync(backupPath)) {
			await fs.promises.unlink(backupPath);
		}
	});
});
