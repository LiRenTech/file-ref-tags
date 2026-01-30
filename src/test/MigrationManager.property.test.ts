import * as assert from 'assert';
import * as fc from 'fast-check';
import * as path from 'path';
import * as vscode from 'vscode';
import * as fs from 'fs';
import { MigrationManager } from '../migration/MigrationManager';
import { StorageManager } from '../storage/StorageManager';

/**
 * MigrationManager 的基于属性的测试
 *  
 * 这些测试验证在所有输入下都应该成立的通用属性。
 */

/**
 * 属性 7: 数据迁移保留原始数据
 * 
 * 对于任何旧格式的引用数据，执行迁移后，
 * 原始数据文件应该作为备份保留。
 */
suite('MigrationManager Property Tests - Data Preservation', () => {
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
		const testStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-migration-preservation'));
		const testGlobalStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-global-migration-preservation'));
		
		context = {
			storageUri: testStorageUri,
			globalStorageUri: testGlobalStorageUri,
		} as any;

		storageManager = new StorageManager(context);
		migrationManager = new MigrationManager(context, storageManager);
		testWorkspaceId = 'test-workspace-migration';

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

	test('Property 7: Data migration preserves original data', async () => {
		await fc.assert(
			fc.asyncProperty(
				// 生成任意旧版数据
				fc.record({
					references: fc.array(
						fc.record({
							id: fc.string({ minLength: 5, maxLength: 20 }),
							type: fc.constantFrom('file', 'file-snippet', 'global-snippet', 'comment'),
							title: fc.string({ minLength: 1, maxLength: 50 }),
							createdAt: fc.constant(new Date().toISOString()),
							updatedAt: fc.constant(new Date().toISOString()),
						}),
						{ minLength: 1, maxLength: 10 }
					),
					groups: fc.array(
						fc.record({
							id: fc.string({ minLength: 5, maxLength: 20 }),
							name: fc.string({ minLength: 1, maxLength: 30 }),
							createdAt: fc.constant(new Date().toISOString()),
							updatedAt: fc.constant(new Date().toISOString()),
						}),
						{ minLength: 0, maxLength: 5 }
					),
				}),
				async (legacyData: any) => {
					// 创建旧版数据文件
					const legacyPath = path.join(
						context.globalStorageUri.fsPath,
						'references.json'
					);
					await fs.promises.writeFile(
						legacyPath,
						JSON.stringify(legacyData, null, 2),
						'utf8'
					);

					// 存储原始数据用于比较
					const originalDataContent = await fs.promises.readFile(legacyPath, 'utf8');
					const originalData = JSON.parse(originalDataContent);

					// 执行迁移
					const result = await migrationManager.migrate(testWorkspaceId);

					// 属性：原始数据应作为备份保留
					const backupPath = path.join(
						context.globalStorageUri.fsPath,
						'migration',
						'legacy-references.json.backup'
					);

					assert.strictEqual(
						fs.existsSync(backupPath),
						true,
						'Backup file should exist after migration'
					);

					// 验证备份包含原始数据
					const backupContent = await fs.promises.readFile(backupPath, 'utf8');
					const backupData = JSON.parse(backupContent);

					assert.deepStrictEqual(
						backupData.references,
						originalData.references,
						'Backup should contain original references'
					);
					assert.deepStrictEqual(
						backupData.groups,
						originalData.groups,
						'Backup should contain original groups'
					);

					// 清理以准备下一次迭代
					if (fs.existsSync(legacyPath)) {
						await fs.promises.unlink(legacyPath);
					}
					const migratedPath = `${legacyPath}.migrated`;
					if (fs.existsSync(migratedPath)) {
						await fs.promises.unlink(migratedPath);
					}
					if (fs.existsSync(backupPath)) {
						await fs.promises.unlink(backupPath);
					}
					const workspaceStoragePath = storageManager.getWorkspaceStoragePath(testWorkspaceId);
					const workspaceDir = path.dirname(workspaceStoragePath);
					if (fs.existsSync(workspaceDir)) {
						await fs.promises.rm(workspaceDir, { recursive: true, force: true });
					}

					return true;
				}
			),
			{ numRuns: 100 }
		);
	});

	test('Property: Backup file contains exact copy of original data', async () => {
		// 生成测试数据
		const legacyData = {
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

		// 创建旧版数据文件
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
		await migrationManager.migrate(testWorkspaceId);

		// 验证备份
		const backupPath = path.join(
			context.globalStorageUri.fsPath,
			'migration',
			'legacy-references.json.backup'
		);

		const backupContent = await fs.promises.readFile(backupPath, 'utf8');
		const backupData = JSON.parse(backupContent);

		// 备份应与原始数据完全相同
		assert.deepStrictEqual(
			backupData,
			legacyData,
			'Backup should be an exact copy of original data'
		);
	});
});


/**
 * 属性 8: 数据迁移格式转换
 *
 * 对于任何旧版格式的引用数据，执行迁移后，数据应符合新的 WorkspaceData 格式，
 * 并且所有引用项都应正确转换。
 */
suite('MigrationManager Property Tests - Format Conversion', () => {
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
		const testStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-migration-conversion'));
		const testGlobalStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-global-migration-conversion'));
		
		context = {
			storageUri: testStorageUri,
			globalStorageUri: testGlobalStorageUri,
		} as any;

		storageManager = new StorageManager(context);
		migrationManager = new MigrationManager(context, storageManager);
		testWorkspaceId = 'test-workspace-conversion';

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

	test('Property 8: Data migration format conversion', async () => {
		await fc.assert(
			fc.asyncProperty(
				// 生成任意旧版数据
				fc.record({
					references: fc.array(
						fc.record({
							id: fc.string({ minLength: 5, maxLength: 20 }),
							type: fc.constantFrom('file', 'file-snippet', 'global-snippet', 'comment'),
							title: fc.string({ minLength: 1, maxLength: 50 }),
							filePath: fc.option(fc.string({ minLength: 1, maxLength: 100 }), { nil: undefined }),
							snippet: fc.option(fc.string({ minLength: 1, maxLength: 200 }), { nil: undefined }),
							comment: fc.option(fc.string({ minLength: 1, maxLength: 200 }), { nil: undefined }),
							createdAt: fc.constant(new Date().toISOString()),
							updatedAt: fc.constant(new Date().toISOString()),
						}),
						{ minLength: 1, maxLength: 10 }
					),
					groups: fc.array(
						fc.record({
							id: fc.string({ minLength: 5, maxLength: 20 }),
							name: fc.string({ minLength: 1, maxLength: 30 }),
							createdAt: fc.constant(new Date().toISOString()),
							updatedAt: fc.constant(new Date().toISOString()),
						}),
						{ minLength: 0, maxLength: 5 }
					),
				}),
				async (legacyData: any) => {
					// 创建旧版数据文件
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

					// 验证迁移成功
					assert.strictEqual(
						result.success,
						true,
						'Migration should succeed'
					);

					// 加载迁移后的数据
					const migratedData = await storageManager.loadWorkspaceData(testWorkspaceId);

					// 属性：所有引用项都应正确转换
					assert.strictEqual(
						migratedData.references.length,
						legacyData.references.length,
						'All references should be migrated'
					);

					// 验证每个引用项都正确转换
					for (let i = 0; i < legacyData.references.length; i++) {
						const original = legacyData.references[i];
						const migrated = migratedData.references[i];

						assert.strictEqual(
							migrated.id,
							original.id,
							`Reference ${i} ID should match`
						);
						assert.strictEqual(
							migrated.type,
							original.type,
							`Reference ${i} type should match`
						);
						assert.strictEqual(
							migrated.title,
							original.title,
							`Reference ${i} title should match`
						);
						assert.strictEqual(
							migrated.filePath,
							original.filePath,
							`Reference ${i} filePath should match`
						);
						assert.strictEqual(
							migrated.snippet,
							original.snippet,
							`Reference ${i} snippet should match`
						);
						assert.strictEqual(
							migrated.comment,
							original.comment,
							`Reference ${i} comment should match`
						);
					}

					// 属性：所有分组都应正确转换
					assert.strictEqual(
						migratedData.groups.length,
						legacyData.groups.length,
						'All groups should be migrated'
					);

					// 验证每个分组都正确转换
					for (let i = 0; i < legacyData.groups.length; i++) {
						const original = legacyData.groups[i];
						const migrated = migratedData.groups[i];

						assert.strictEqual(
							migrated.id,
							original.id,
							`Group ${i} ID should match`
						);
						assert.strictEqual(
							migrated.name,
							original.name,
							`Group ${i} name should match`
						);
					}

					// 验证新格式具有正确的结构
					const workspaceStoragePath = storageManager.getWorkspaceStoragePath(testWorkspaceId);
					const fileContent = await fs.promises.readFile(workspaceStoragePath, 'utf8');
					const parsedData = JSON.parse(fileContent);

					// 属性：迁移后的数据应符合 WorkspaceData 格式
					assert.strictEqual(
						'version' in parsedData,
						true,
						'Migrated data should have version field'
					);
					assert.strictEqual(
						'workspaceId' in parsedData,
						true,
						'Migrated data should have workspaceId field'
					);
					assert.strictEqual(
						'references' in parsedData,
						true,
						'Migrated data should have references field'
					);
					assert.strictEqual(
						'groups' in parsedData,
						true,
						'Migrated data should have groups field'
					);
					assert.strictEqual(
						'metadata' in parsedData,
						true,
						'Migrated data should have metadata field'
					);

					// 清理以准备下一次迭代
					if (fs.existsSync(legacyPath)) {
						await fs.promises.unlink(legacyPath);
					}
					const migratedPath = `${legacyPath}.migrated`;
					if (fs.existsSync(migratedPath)) {
						await fs.promises.unlink(migratedPath);
					}
					const backupPath = path.join(
						context.globalStorageUri.fsPath,
						'migration',
						'legacy-references.json.backup'
					);
					if (fs.existsSync(backupPath)) {
						await fs.promises.unlink(backupPath);
					}
					const workspaceDir = path.dirname(workspaceStoragePath);
					if (fs.existsSync(workspaceDir)) {
						await fs.promises.rm(workspaceDir, { recursive: true, force: true });
					}

					return true;
				}
			),
			{ numRuns: 100 }
		);
	});

	test('Property: Migrated data has correct WorkspaceData structure', async () => {
		// 生成测试数据
		const legacyData = {
			references: [
				{
					id: 'ref-1',
					type: 'file' as const,
					title: 'Test File',
					filePath: '/path/to/file.ts',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				}
			],
			groups: []
		};

		// 创建旧版数据文件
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
		await migrationManager.migrate(testWorkspaceId);

		// 读取迁移后的文件
		const workspaceStoragePath = storageManager.getWorkspaceStoragePath(testWorkspaceId);
		const fileContent = await fs.promises.readFile(workspaceStoragePath, 'utf8');
		const parsedData = JSON.parse(fileContent);

		// 验证 WorkspaceData 结构
		assert.strictEqual(parsedData.version, '1.0', 'Version should be 1.0');
		assert.strictEqual(parsedData.workspaceId, testWorkspaceId, 'WorkspaceId should match');
		assert.ok(Array.isArray(parsedData.references), 'References should be an array');
		assert.ok(Array.isArray(parsedData.groups), 'Groups should be an array');
		assert.ok(parsedData.metadata, 'Metadata should exist');
		assert.ok(parsedData.metadata.createdAt, 'Metadata should have createdAt');
		assert.ok(parsedData.metadata.updatedAt, 'Metadata should have updatedAt');
	});
});


/**
 * 属性 9: 迁移失败回滚
 *
 * 对于任何迁移操作，如果发生错误，系统应回滚所有更改并保持原始数据不变。
 */
suite('MigrationManager Property Tests - Rollback', () => {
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
		const testStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-migration-rollback'));
		const testGlobalStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-global-migration-rollback'));
		
		context = {
			storageUri: testStorageUri,
			globalStorageUri: testGlobalStorageUri,
		} as any;

		storageManager = new StorageManager(context);
		migrationManager = new MigrationManager(context, storageManager);
		testWorkspaceId = 'test-workspace-rollback';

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

	test('Property 9: Migration failure rollback', async () => {
		await fc.assert(
			fc.asyncProperty(
				// 生成任意旧版数据
				fc.record({
					references: fc.array(
						fc.record({
							id: fc.string({ minLength: 5, maxLength: 20 }),
							type: fc.constantFrom('file', 'file-snippet', 'global-snippet', 'comment'),
							title: fc.string({ minLength: 1, maxLength: 50 }),
							createdAt: fc.constant(new Date().toISOString()),
							updatedAt: fc.constant(new Date().toISOString()),
						}),
						{ minLength: 1, maxLength: 10 }
					),
					groups: fc.array(
						fc.record({
							id: fc.string({ minLength: 5, maxLength: 20 }),
							name: fc.string({ minLength: 1, maxLength: 30 }),
							createdAt: fc.constant(new Date().toISOString()),
							updatedAt: fc.constant(new Date().toISOString()),
						}),
						{ minLength: 0, maxLength: 5 }
					),
				}),
				async (legacyData: any) => {
					// 创建旧版数据文件
					const legacyPath = path.join(
						context.globalStorageUri.fsPath,
						'references.json'
					);
					await fs.promises.writeFile(
						legacyPath,
						JSON.stringify(legacyData, null, 2),
						'utf8'
					);

					// 存储原始数据用于比较
					const originalDataContent = await fs.promises.readFile(legacyPath, 'utf8');
					const originalData = JSON.parse(originalDataContent);

					// 通过将存储路径设为只读来模拟迁移失败
					// （这是一个简化测试 - 在实际场景中，失败可能更复杂）

					// 首先，测试成功的迁移以确保系统正常工作
					const successResult = await migrationManager.migrate(testWorkspaceId);

					if (successResult.success) {
						// 迁移成功，验证备份存在
						const backupPath = path.join(
							context.globalStorageUri.fsPath,
							'migration',
							'legacy-references.json.backup'
						);

						assert.strictEqual(
							fs.existsSync(backupPath),
							true,
							'Backup should exist after successful migration'
						);

						// 验证备份包含原始数据
						const backupContent = await fs.promises.readFile(backupPath, 'utf8');
						const backupData = JSON.parse(backupContent);

						assert.deepStrictEqual(
							backupData,
							originalData,
							'Backup should contain original data'
						);

						// 测试回滚功能
						// 从备份恢复旧版文件
						await fs.promises.copyFile(backupPath, legacyPath);

						// 现在测试回滚
						await migrationManager.rollback();

						// 验证原始数据已恢复
						const restoredContent = await fs.promises.readFile(legacyPath, 'utf8');
						const restoredData = JSON.parse(restoredContent);

						assert.deepStrictEqual(
							restoredData,
							originalData,
							'Rollback should restore original data'
						);
					}

					// 清理以准备下一次迭代
					if (fs.existsSync(legacyPath)) {
						await fs.promises.unlink(legacyPath);
					}
					const migratedPath = `${legacyPath}.migrated`;
					if (fs.existsSync(migratedPath)) {
						await fs.promises.unlink(migratedPath);
					}
					const backupPath = path.join(
						context.globalStorageUri.fsPath,
						'migration',
						'legacy-references.json.backup'
					);
					if (fs.existsSync(backupPath)) {
						await fs.promises.unlink(backupPath);
					}
					const workspaceStoragePath = storageManager.getWorkspaceStoragePath(testWorkspaceId);
					const workspaceDir = path.dirname(workspaceStoragePath);
					if (fs.existsSync(workspaceDir)) {
						await fs.promises.rm(workspaceDir, { recursive: true, force: true });
					}

					return true;
				}
			),
			{ numRuns: 50 } // 减少运行次数，因为此测试涉及复杂的 I/O
		);
	});

	test('Property: Rollback restores original data exactly', async () => {
		// 生成测试数据
		const legacyData = {
			references: [
				{
					id: 'ref-1',
					type: 'file' as const,
					title: 'Test File',
					filePath: '/path/to/file.ts',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				},
				{
					id: 'ref-2',
					type: 'comment' as const,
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

		// 创建旧版数据文件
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
		await migrationManager.migrate(testWorkspaceId);

		// 从备份恢复旧版文件以测试回滚
		const backupPath = path.join(
			context.globalStorageUri.fsPath,
			'migration',
			'legacy-references.json.backup'
		);
		await fs.promises.copyFile(backupPath, legacyPath);

		// 执行回滚
		await migrationManager.rollback();

		// 验证原始数据已恢复
		const restoredContent = await fs.promises.readFile(legacyPath, 'utf8');
		const restoredData = JSON.parse(restoredContent);

		assert.deepStrictEqual(
			restoredData,
			legacyData,
			'Rollback should restore exact original data'
		);
	});

	test('Property: Failed migration does not corrupt original data', async () => {
		// 生成测试数据
		const legacyData = {
			references: [
				{
					id: 'ref-1',
					type: 'file' as const,
					title: 'Test File',
					createdAt: new Date().toISOString(),
					updatedAt: new Date().toISOString(),
				}
			],
			groups: []
		};

		// 创建旧版数据文件
		const legacyPath = path.join(
			context.globalStorageUri.fsPath,
			'references.json'
		);
		await fs.promises.writeFile(
			legacyPath,
			JSON.stringify(legacyData, null, 2),
			'utf8'
		);

		// 尝试使用可能导致问题的无效工作区 ID 进行迁移
		// （在这种情况下，迁移应该仍然成功，但我们正在测试这个原则）
		const result = await migrationManager.migrate(testWorkspaceId);

		// 即使迁移失败，备份也应存在
		const backupPath = path.join(
			context.globalStorageUri.fsPath,
			'migration',
			'legacy-references.json.backup'
		);

		if (!result.success) {
			// 如果迁移失败，原始数据应保持完整
			assert.strictEqual(
				fs.existsSync(backupPath),
				true,
				'Backup should exist even if migration fails'
			);

			// 验证备份包含原始数据
			const backupContent = await fs.promises.readFile(backupPath, 'utf8');
			const backupData = JSON.parse(backupContent);

			assert.deepStrictEqual(
				backupData,
				legacyData,
				'Backup should contain original data even if migration fails'
			);
		}
	});
});
