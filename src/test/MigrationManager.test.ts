import * as assert from 'assert';
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { MigrationManager } from '../migration/MigrationManager';
import { StorageManager } from '../storage/StorageManager';

/**
 * MigrationManager 的单元测试
 * 
 * 这些测试验证特定示例和边缘情况。
 */

suite('MigrationManager Unit Tests', () => {
	let context: vscode.ExtensionContext;
	let storageManager: StorageManager;
	let migrationManager: MigrationManager;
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
		const testStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-migration-unit'));
		const testGlobalStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-global-migration-unit'));
		
		context = {
			storageUri: testStorageUri,
			globalStorageUri: testGlobalStorageUri,
		} as any;

		storageManager = new StorageManager(context);
		migrationManager = new MigrationManager(context, storageManager);
		testWorkspaceId = 'test-workspace-unit';

		// 清理测试目录
		const globalStorageDir = context.globalStorageUri.fsPath;
		if (fs.existsSync(globalStorageDir)) {
			await fs.promises.rm(globalStorageDir, { recursive: true, force: true });
		}
		await fs.promises.mkdir(globalStorageDir, { recursive: true });

		if (context.storageUri) {
			const storageDir = context.storageUri.fsPath;
			if (fs.existsSync(storageDir)) {
				await fs.promises.rm(storageDir, { recursive: true, force: true });
			}
		}
	});

	teardown(async () => {
		// 清理测试目录
		const globalStorageDir = context.globalStorageUri.fsPath;
		if (fs.existsSync(globalStorageDir)) {
			await fs.promises.rm(globalStorageDir, { recursive: true, force: true });
		}

		if (context.storageUri) {
			const storageDir = context.storageUri.fsPath;
			if (fs.existsSync(storageDir)) {
				await fs.promises.rm(storageDir, { recursive: true, force: true });
			}
		}
	});

	/**
	 * Test: 检测旧格式数据
	 */
	test('Should detect legacy format data', async () => {
		// 创建旧版数据文件
		const legacyData = {
			references: [
				{
					id: 'ref-1',
					type: 'file',
					title: 'Test File',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				}
			],
			groups: []
		};

		const legacyPath = path.join(
			context.globalStorageUri.fsPath,
			'references.json'
		);
		await fs.promises.writeFile(
			legacyPath,
			JSON.stringify(legacyData, null, 2),
			'utf8'
		);

		// 检查是否需要迁移
		const needsMigration = migrationManager.needsMigration();

		assert.strictEqual(
			needsMigration,
			true,
			'Should detect legacy format data'
		);
	});

	/**
	 * Test: 不检测新格式数据
	 */
	test('Should not detect new format data as needing migration', async () => {
		// 创建新格式数据文件
		const newFormatData = {
			version: '1.0',
			workspaceId: 'test-workspace',
			references: [
				{
					id: 'ref-1',
					type: 'file',
					title: 'Test File',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				}
			],
			groups: [],
			metadata: {
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
			}
		};

		const legacyPath = path.join(
			context.globalStorageUri.fsPath,
			'references.json'
		);
		await fs.promises.writeFile(
			legacyPath,
			JSON.stringify(newFormatData, null, 2),
			'utf8'
		);

		// 检查是否需要迁移
		const needsMigration = migrationManager.needsMigration();

		assert.strictEqual(
			needsMigration,
			false,
			'Should not detect new format data as needing migration'
		);
	});

	/**
	 * Test: 文件不存在时不需要迁移
	 */
	test('Should not need migration when file does not exist', () => {
		const needsMigration = migrationManager.needsMigration();

		assert.strictEqual(
			needsMigration,
			false,
			'Should not need migration when file does not exist'
		);
	});

	/**
	 * Test: 迁移成功场景
	 */
	test('Should successfully migrate legacy data', async () => {
		// 创建旧版数据文件
		const legacyData = {
			references: [
				{
					id: 'ref-1',
					type: 'file',
					title: 'Test File 1',
					filePath: '/path/to/file1.ts',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				},
				{
					id: 'ref-2',
					type: 'comment',
					title: 'Test Comment',
					comment: 'This is a test comment',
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

		const legacyPath = path.join(
			context.globalStorageUri.fsPath,
			'references.json'
		);
		await fs.promises.writeFile(
			legacyPath,
			JSON.stringify(legacyData, null, 2),
			'utf8'
		);

		// 执行迁移
		const result = await migrationManager.migrate(testWorkspaceId);

		// 验证迁移结果
		assert.strictEqual(result.success, true, 'Migration should succeed');
		assert.strictEqual(result.migratedCount, 3, 'Should migrate 3 items (2 references + 1 group)');
		assert.strictEqual(result.errors.length, 0, 'Should have no errors');

		// 验证迁移后的数据
		const migratedData = await storageManager.loadWorkspaceData(testWorkspaceId);
		assert.strictEqual(migratedData.references.length, 2, 'Should have 2 references');
		assert.strictEqual(migratedData.groups.length, 1, 'Should have 1 group');

		// 验证备份已创建
		const backupPath = path.join(
			context.globalStorageUri.fsPath,
			'migration',
			'legacy-references.json.backup'
		);
		assert.strictEqual(
			fs.existsSync(backupPath),
			true,
			'Backup file should exist'
		);

		// 验证原始文件已重命名
		const migratedPath = `${legacyPath}.migrated`;
		assert.strictEqual(
			fs.existsSync(migratedPath),
			true,
			'Original file should be renamed to .migrated'
		);
	});

	/**
	 * Test: 迁移失败回滚
	 */
	test('Should rollback on migration failure', async () => {
		// 创建旧版数据文件
		const legacyData = {
			references: [
				{
					id: 'ref-1',
					type: 'file',
					title: 'Test File',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				}
			],
			groups: []
		};

		const legacyPath = path.join(
			context.globalStorageUri.fsPath,
			'references.json'
		);
		await fs.promises.writeFile(
			legacyPath,
			JSON.stringify(legacyData, null, 2),
			'utf8'
		);

		// 首先执行成功的迁移以创建备份
		await migrationManager.migrate(testWorkspaceId);

		// 恢复旧版文件以测试回滚
		const backupPath = path.join(
			context.globalStorageUri.fsPath,
			'migration',
			'legacy-references.json.backup'
		);
		await fs.promises.copyFile(backupPath, legacyPath);

		// 执行回滚
		await migrationManager.rollback();

		// 验证原始数据已恢复
		assert.strictEqual(
			fs.existsSync(legacyPath),
			true,
			'Legacy file should be restored'
		);

		const restoredContent = await fs.promises.readFile(legacyPath, 'utf8');
		const restoredData = JSON.parse(restoredContent);

		assert.deepStrictEqual(
			restoredData,
			legacyData,
			'Restored data should match original'
		);
	});

	/**
	 * Test: 迁移结果报告
	 */
	test('Should report migration results correctly', async () => {
		// 创建包含多个项目的旧版数据文件
		const legacyData = {
			references: [
				{
					id: 'ref-1',
					type: 'file',
					title: 'Test File 1',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				},
				{
					id: 'ref-2',
					type: 'file',
					title: 'Test File 2',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				},
				{
					id: 'ref-3',
					type: 'comment',
					title: 'Test Comment',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				}
			],
			groups: [
				{
					id: 'group-1',
					name: 'Group 1',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				},
				{
					id: 'group-2',
					name: 'Group 2',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				}
			]
		};

		const legacyPath = path.join(
			context.globalStorageUri.fsPath,
			'references.json'
		);
		await fs.promises.writeFile(
			legacyPath,
			JSON.stringify(legacyData, null, 2),
			'utf8'
		);

		// 执行迁移
		const result = await migrationManager.migrate(testWorkspaceId);

		// 验证结果
		assert.strictEqual(result.success, true, 'Migration should succeed');
		assert.strictEqual(
			result.migratedCount,
			5,
			'Should report correct count (3 references + 2 groups)'
		);
		assert.strictEqual(result.errors.length, 0, 'Should have no errors');
	});

	/**
	 * Test: 获取迁移状态信息
	 */
	test('Should get migration status correctly', async () => {
		// 初始状态，不需要迁移
		let status = migrationManager.getMigrationStatus();
		assert.strictEqual(status.needsMigration, false, 'Should not need migration initially');
		assert.strictEqual(status.legacyDataExists, false, 'Legacy data should not exist');
		assert.strictEqual(status.backupExists, false, 'Backup should not exist');

		// 创建旧版数据
		const legacyData = {
			references: [
				{
					id: 'ref-1',
					type: 'file',
					title: 'Test File',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				}
			],
			groups: []
		};

		const legacyPath = path.join(
			context.globalStorageUri.fsPath,
			'references.json'
		);
		await fs.promises.writeFile(
			legacyPath,
			JSON.stringify(legacyData, null, 2),
			'utf8'
		);

		// 再次检查状态
		status = migrationManager.getMigrationStatus();
		assert.strictEqual(status.needsMigration, true, 'Should need migration');
		assert.strictEqual(status.legacyDataExists, true, 'Legacy data should exist');
		assert.strictEqual(status.backupExists, false, 'Backup should not exist yet');

		// 执行迁移
		await migrationManager.migrate(testWorkspaceId);

		// 检查迁移后的状态
		status = migrationManager.getMigrationStatus();
		assert.strictEqual(status.backupExists, true, 'Backup should exist after migration');
	});

	/**
	 * Test: 处理空的旧格式数据
	 */
	test('Should handle empty legacy data', async () => {
		// 创建空的旧版数据文件
		const legacyData = {
			references: [],
			groups: []
		};

		const legacyPath = path.join(
			context.globalStorageUri.fsPath,
			'references.json'
		);
		await fs.promises.writeFile(
			legacyPath,
			JSON.stringify(legacyData, null, 2),
			'utf8'
		);

		// 执行迁移
		const result = await migrationManager.migrate(testWorkspaceId);

		// 验证迁移结果
		assert.strictEqual(result.success, true, 'Migration should succeed');
		assert.strictEqual(result.migratedCount, 0, 'Should migrate 0 items');

		// 验证迁移后的数据
		const migratedData = await storageManager.loadWorkspaceData(testWorkspaceId);
		assert.strictEqual(migratedData.references.length, 0, 'Should have 0 references');
		assert.strictEqual(migratedData.groups.length, 0, 'Should have 0 groups');
	});

	/**
	 * Test: 处理仅包含引用数组的旧格式
	 */
	test('Should handle legacy data with only references array', async () => {
		// 创建仅包含引用数组的旧版数据文件（更旧的格式）
		const legacyData = [
			{
				id: 'ref-1',
				type: 'file',
				title: 'Test File',
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
			}
		];

		const legacyPath = path.join(
			context.globalStorageUri.fsPath,
			'references.json'
		);
		await fs.promises.writeFile(
			legacyPath,
			JSON.stringify(legacyData, null, 2),
			'utf8'
		);

		// 检查是否需要迁移
		const needsMigration = migrationManager.needsMigration();
		assert.strictEqual(
			needsMigration,
			true,
			'Should detect array format as legacy'
		);
	});
});
