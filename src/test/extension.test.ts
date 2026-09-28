import * as assert from 'assert';
import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import { WorkspaceManager } from '../workspace/WorkspaceManager';
import { StorageManager } from '../storage/StorageManager';
import { MigrationManager } from '../migration/MigrationManager';
import { ReferenceDataManager } from '../extension';

suite('Integration Test Suite', () => {
	vscode.window.showInformationMessage('Start integration tests.');

	let context: vscode.ExtensionContext;
	let workspaceManager: WorkspaceManager;
	let storageManager: StorageManager;
	let migrationManager: MigrationManager;

	// 在所有测试之前进行设置
	suiteSetup(async function() {
		this.timeout(10000); // 增加设置的超时时间
		
		// 获取扩展上下文
		const extension = vscode.extensions.getExtension('lirentech.file-ref-tags');
		if (!extension) {
			throw new Error('Extension not found');
		}
		
		await extension.activate();
		context = extension.exports?.context || (extension as any)._context;
		
		if (!context) {
			throw new Error('Extension context not available');
		}

		// 初始化管理器
		workspaceManager = new WorkspaceManager();
		storageManager = new StorageManager(context);
		migrationManager = new MigrationManager(context, storageManager);
	});

	suite('Complete Workspace Switching Flow', () => {
		test('Should switch workspace and load correct data', async function() {
			this.timeout(5000);

			// 创建数据管理器
			const dataManager = new ReferenceDataManager(context, workspaceManager);
			
			// 等待异步数据加载完成
			await new Promise(resolve => setTimeout(resolve, 200));

			// 获取当前工作区 ID
			const currentWorkspaceId = workspaceManager.getCurrentWorkspaceId();
			assert.ok(currentWorkspaceId !== undefined, 'Workspace ID should be defined');

			// 向当前工作区添加引用
			const ref1 = await dataManager.addReference({
				type: 'comment',
				title: 'Test Reference 1'
			});
			
			// 验证引用已添加
			const refs = await dataManager.getReferences();
			assert.ok(refs.length >= 1, 'Should have at least 1 reference');
			const addedRef = refs.find(r => r.id === ref1.id);
			assert.ok(addedRef !== undefined, 'Added reference should exist');

			// 释放第一个管理器以刷新待保存的数据
			await dataManager.dispose();
			
			// 等待一段时间以确保文件系统操作完成
			await new Promise(resolve => setTimeout(resolve, 100));

			// 通过创建新的数据管理器来模拟工作区切换
			// （在实际场景中，这会在工作区更改时发生）
			const dataManager2 = new ReferenceDataManager(context, workspaceManager);
			
			// 等待异步数据加载完成
			await new Promise(resolve => setTimeout(resolve, 200));
			
			// 新管理器应该加载相同的数据
			const refs2 = await dataManager2.getReferences();
			assert.ok(refs2.length >= 1, 'Should have at least 1 reference after reload');
			
			// 清理
			await dataManager2.dispose();
		});

		test('Should isolate data between different workspace contexts', async function() {
			this.timeout(5000);

			const dataManager = new ReferenceDataManager(context, workspaceManager);
			
			// 等待异步数据加载完成
			await new Promise(resolve => setTimeout(resolve, 100));
			
			const currentWorkspaceId = workspaceManager.getCurrentWorkspaceId();

			// 向当前工作区添加引用
			const ref1 = await dataManager.addReference({
				type: 'comment',
				title: 'Workspace 1 Reference'
			});

			const refsWorkspace1 = await dataManager.getReferences();
			const countWorkspace1 = refsWorkspace1.length;

			// 通过手动切换来模拟切换到不同的工作区
			const fakeWorkspaceId = 'test-workspace-' + Date.now();
			await dataManager.switchWorkspace(fakeWorkspaceId);

			// 新工作区应该有空数据
			const refsWorkspace2 = await dataManager.getReferences();
			assert.strictEqual(refsWorkspace2.length, 0, 'New workspace should have no references');

			// 向新工作区添加引用
			const ref2 = await dataManager.addReference({
				type: 'comment',
				title: 'Workspace 2 Reference'
			});

			const refsWorkspace2After = await dataManager.getReferences();
			assert.strictEqual(refsWorkspace2After.length, 1, 'New workspace should have 1 reference');

			// 切换回原始工作区
			await dataManager.switchWorkspace(currentWorkspaceId);

			// 应该看到原始工作区的数据
			const refsBackToWorkspace1 = await dataManager.getReferences();
			assert.ok(refsBackToWorkspace1.length >= countWorkspace1, 'Original workspace should have its data');
			
			// 清理假工作区
			dataManager.clearCache(fakeWorkspaceId);
		});
	});

	suite('Data Migration Flow', () => {
		test('Should detect legacy data correctly', function() {
			this.timeout(3000);

			// 检查迁移状态
			const status = migrationManager.getMigrationStatus();
			assert.ok(status !== undefined, 'Migration status should be available');
			assert.ok(typeof status.needsMigration === 'boolean', 'needsMigration should be boolean');
			assert.ok(typeof status.legacyDataExists === 'boolean', 'legacyDataExists should be boolean');
		});

		test.skip('Should handle migration when legacy data exists', async function() {
			// 此测试被跳过，因为它需要特定的存储设置
			// 这在所有测试环境中可能不可用
			// 迁移功能在 MigrationManager.test.ts 中进行测试
			this.timeout(5000);

			// 创建用于测试的假遗留数据
			const legacyPath = path.join(context.globalStorageUri.fsPath, 'references.json');
			const legacyDir = path.dirname(legacyPath);

			// 确保目录存在
			if (!fs.existsSync(legacyDir)) {
				fs.mkdirSync(legacyDir, { recursive: true });
			}

			// 创建遗留数据文件
			const legacyData = {
				references: [
					{
						id: 'legacy-ref-1',
						type: 'comment',
						title: 'Legacy Reference',
						createdAt: new Date().toISOString(),
						updatedAt: new Date().toISOString()
					}
				],
				groups: []
			};

			fs.writeFileSync(legacyPath, JSON.stringify(legacyData, null, 2));

			// 检查是否需要迁移
			const needsMigration = migrationManager.needsMigration();
			assert.strictEqual(needsMigration, true, 'Should detect legacy data');

			// 执行迁移
			const currentWorkspaceId = workspaceManager.getCurrentWorkspaceId();
			const result = await migrationManager.migrate(currentWorkspaceId);

			// 验证迁移结果
			assert.strictEqual(result.success, true, 'Migration should succeed');
			assert.ok(result.migratedCount > 0, 'Should migrate at least 1 item');
			assert.strictEqual(result.errors.length, 0, 'Should have no errors');

			// 通过直接从存储加载来验证迁移的数据是否可访问
			// 注意：我们直接使用 storageManager 而不是 ReferenceDataManager
			// 因为 ReferenceDataManager 会创建自己的 StorageManager 实例
			const migratedData = await storageManager.loadWorkspaceData(currentWorkspaceId);
			
			// 应该有迁移的引用
			const migratedRef = migratedData.references.find(r => r.title === 'Legacy Reference');
			assert.ok(migratedRef !== undefined, 'Migrated reference should be accessible');
		});
	});

	suite('Multi-Root Workspace Scenario', () => {
		test('Should handle multi-root workspace folder IDs', function() {
			this.timeout(3000);

			// 获取所有工作区文件夹 ID
			const folderIds = workspaceManager.getAllWorkspaceFolderIds();
			assert.ok(folderIds instanceof Map, 'Should return a Map');

			// 如果有工作区文件夹，验证它们有 ID
			const workspaceFolders = vscode.workspace.workspaceFolders;
			if (workspaceFolders && workspaceFolders.length > 0) {
				assert.ok(folderIds.size > 0, 'Should have folder IDs for workspace folders');
				
				// 验证每个文件夹都有唯一的 ID
				const ids = Array.from(folderIds.values());
				const uniqueIds = new Set(ids);
				assert.strictEqual(ids.length, uniqueIds.size, 'All folder IDs should be unique');
			}
		});

		test('Should add references to specific workspace folders', async function() {
			this.timeout(5000);

			const workspaceFolders = vscode.workspace.workspaceFolders;
			if (!workspaceFolders || workspaceFolders.length === 0) {
				this.skip(); // 如果没有工作区文件夹则跳过
				return;
			}

			const dataManager = new ReferenceDataManager(context, workspaceManager);
			const firstFolder = workspaceFolders[0];

			// 向特定文件夹添加引用
			const ref = await dataManager.addReferenceToFolder(firstFolder.uri, {
				type: 'comment',
				title: 'Folder-specific Reference'
			});

			// 验证引用已添加
			assert.ok(ref.id, 'Reference should have an ID');
			
			// 在多根工作区中，引用应该有 workspaceId
			if (workspaceFolders.length > 1) {
				assert.ok(ref.workspaceId, 'Reference should have workspaceId in multi-root workspace');
			}
		});
	});

	suite('Error Recovery Flow', () => {
		test('Should handle missing workspace gracefully', async function() {
			this.timeout(3000);

			const dataManager = new ReferenceDataManager(context, workspaceManager);

			// 尝试切换到不存在的工作区
			const fakeWorkspaceId = 'non-existent-workspace-' + Date.now();
			
			// 不应该抛出错误
			await dataManager.switchWorkspace(fakeWorkspaceId);

			// 应该返回空数据
			const refs = await dataManager.getReferences();
			assert.strictEqual(refs.length, 0, 'Should return empty references for non-existent workspace');

			const groups = await dataManager.getGroups();
			assert.strictEqual(groups.length, 0, 'Should return empty groups for non-existent workspace');
			
			// 清理
			dataManager.clearCache(fakeWorkspaceId);
		});

		test('Should handle corrupted data gracefully', async function() {
			this.timeout(5000);

			// 如果存储 URI 不可用则跳过
			if (!context.globalStorageUri) {
				this.skip();
				return;
			}

			const fakeWorkspaceId = 'corrupted-workspace-' + Date.now();
			let corruptedPath: string;
			try {
				corruptedPath = storageManager.getWorkspaceStoragePath(fakeWorkspaceId);
			} catch (e) {
				// 如果存储路径不可用则跳过
				this.skip();
				return;
			}
			const corruptedDir = path.dirname(corruptedPath);

			// 创建损坏的数据文件
			if (!fs.existsSync(corruptedDir)) {
				fs.mkdirSync(corruptedDir, { recursive: true });
			}
			fs.writeFileSync(corruptedPath, 'invalid json {{{');

			// 尝试加载损坏的数据
			const data = await storageManager.loadWorkspaceData(fakeWorkspaceId);

			// 应该返回空数据而不是抛出错误
			assert.ok(Array.isArray(data.references), 'Should return references array');
			assert.ok(Array.isArray(data.groups), 'Should return groups array');
			assert.strictEqual(data.references.length, 0, 'Should return empty references');
			assert.strictEqual(data.groups.length, 0, 'Should return empty groups');

			// 清理
			try {
				fs.unlinkSync(corruptedPath);
				fs.rmdirSync(corruptedDir);
			} catch (e) {
				// 忽略清理错误
			}
		});
	});
});

suite('Extension Test Suite', () => {
	vscode.window.showInformationMessage('Start all tests.');

	test('Sample test', () => {
		assert.strictEqual(-1, [1, 2, 3].indexOf(5));
		assert.strictEqual(-1, [1, 2, 3].indexOf(0));
	});
});
