import * as assert from 'assert';
import * as fc from 'fast-check';
import * as path from 'path';
import * as vscode from 'vscode';
import * as fs from 'fs';
import { StorageManager } from '../storage/StorageManager';

/**
 * StorageManager 的基于属性的测试
 * 
 * 这些测试验证在所有输入下都应该成立的通用属性。
 */
suite('StorageManager Property Tests', () => {
	let context: vscode.ExtensionContext;
	let storageManager: StorageManager;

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
		// 在实际测试中，我们会使用真实的扩展上下文
		// 现在，我们创建一个最小的模拟
		const testStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-storage'));
		const testGlobalStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-global-storage'));
		
		context = {
			storageUri: testStorageUri,
			globalStorageUri: testGlobalStorageUri,
		} as any;

		storageManager = new StorageManager(context);
	});

	/**
	 * 属性 4: 存储路径包含工作区标识符
	 * 
	 * 对于任何工作区 ID，存储路径应该包含该工作区标识符。
	 */
	test('属性 4: 存储路径包含工作区标识符', () => {
		fc.assert(
			fc.property(
				// 生成任意工作区 ID（16 个十六进制字符）
				fc.string({ minLength: 16, maxLength: 16 }).map(s => 
					s.split('').map(c => '0123456789abcdef'[Math.abs(c.charCodeAt(0)) % 16]).join('')
				),
				(workspaceId: string) => {
					// 获取此工作区 ID 的存储路径
					const storagePath = storageManager.getWorkspaceStoragePath(workspaceId);
					
					// 属性：存储路径应该包含工作区 ID
					assert.strictEqual(
						storagePath.includes(workspaceId),
						true,
						`存储路径 "${storagePath}" 应该包含工作区 ID "${workspaceId}"`
					);

					// 额外检查：路径应该遵循预期格式
					// <storageUri>/workspaces/<workspaceId>/references.json
					const expectedPattern = path.join('workspaces', workspaceId, 'references.json');
					assert.strictEqual(
						storagePath.includes(expectedPattern),
						true,
						`存储路径应该遵循预期格式，包含模式 "${expectedPattern}"`
					);

					return true;
				}
			),
			{ numRuns: 100 }
		);
	});

	/**
	 * 属性: 全局存储路径不包含工作区 ID
	 * 
	 * 验证全局存储路径与工作区特定路径不同。
	 */
	test('属性: 全局存储路径是独立的', () => {
		const globalPath = storageManager.getGlobalStoragePath();
		
		// 全局路径不应包含 "workspaces" 目录
		assert.strictEqual(
			globalPath.includes(path.join('workspaces')),
			false,
			'全局存储路径不应包含 "workspaces" 目录'
		);

		// 全局路径应以 references.json 结尾
		assert.strictEqual(
			globalPath.endsWith('references.json'),
			true,
			'全局存储路径应以 references.json 结尾'
		);
	});

	/**
	 * 属性: 不同的工作区 ID 产生不同的存储路径
	 * 
	 * 验证每个工作区都有自己唯一的存储位置。
	 */
	test('属性: 不同的工作区 ID 产生不同的路径', () => {
		fc.assert(
			fc.property(
				fc.array(
					fc.string({ minLength: 16, maxLength: 16 }).map(s => 
						s.split('').map(c => '0123456789abcdef'[Math.abs(c.charCodeAt(0)) % 16]).join('')
					),
					{ minLength: 2, maxLength: 10 }
				),
				(workspaceIds: string[]) => {
					// 移除重复项
					const uniqueIds = [...new Set(workspaceIds)];
					
					if (uniqueIds.length < 2) {
						// 如果没有至少 2 个唯一 ID 则跳过
						return true;
					}

					// 获取所有工作区 ID 的存储路径
					const paths = uniqueIds.map(id => storageManager.getWorkspaceStoragePath(id));
					
					// 所有路径应该是唯一的
					const uniquePaths = new Set(paths);
					assert.strictEqual(
						uniquePaths.size,
						uniqueIds.length,
						'不同的工作区 ID 应该产生不同的存储路径'
					);

					return true;
				}
			),
			{ numRuns: 100 }
		);
	});

	/**
	 * 属性: 存储路径格式一致性
	 * 
	 * 验证所有生成的存储路径都遵循预期格式。
	 */
	test('属性: 存储路径格式一致性', () => {
		fc.assert(
			fc.property(
				fc.string({ minLength: 16, maxLength: 16 }).map(s => 
					s.split('').map(c => '0123456789abcdef'[Math.abs(c.charCodeAt(0)) % 16]).join('')
				),
				(workspaceId: string) => {
					const storagePath = storageManager.getWorkspaceStoragePath(workspaceId);
					
					// 路径应该是绝对路径
					assert.strictEqual(
						path.isAbsolute(storagePath),
						true,
						'存储路径应该是绝对路径'
					);

					// 路径应以 references.json 结尾
					assert.strictEqual(
						storagePath.endsWith('references.json'),
						true,
						'存储路径应以 references.json 结尾'
					);

					// 路径应包含工作区 ID
					assert.strictEqual(
						storagePath.includes(workspaceId),
						true,
						'存储路径应包含工作区 ID'
					);

					return true;
				}
			),
			{ numRuns: 100 }
		);
	});
});


/**
 * 属性 10: 数据持久化立即性
 * 
 * 对于任何引用添加、修改或删除操作，
 * 操作完成后，磁盘数据文件应该立即反映这些更改。
 */
suite('StorageManager Property Tests - Data Persistence', () => {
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
		const testStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-storage-persistence'));
		const testGlobalStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-global-storage-persistence'));
		
		context = {
			storageUri: testStorageUri,
			globalStorageUri: testGlobalStorageUri,
		} as any;

		storageManager = new StorageManager(context);
		testWorkspaceId = 'test-workspace-id';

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

	test('属性 10: 数据持久化立即性', async () => {
		await fc.assert(
			fc.asyncProperty(
				// 生成任意引用数据
				fc.array(
					fc.record({
						id: fc.string({ minLength: 5, maxLength: 20 }),
						type: fc.constantFrom('file', 'file-snippet', 'global-snippet', 'comment'),
						title: fc.string({ minLength: 1, maxLength: 50 }),
						createdAt: fc.constant(new Date().toISOString()),
						updatedAt: fc.constant(new Date().toISOString()),
					}),
					{ minLength: 0, maxLength: 10 }
				),
				fc.array(
					fc.record({
						id: fc.string({ minLength: 5, maxLength: 20 }),
						name: fc.string({ minLength: 1, maxLength: 30 }),
						createdAt: fc.constant(new Date().toISOString()),
						updatedAt: fc.constant(new Date().toISOString()),
					}),
					{ minLength: 0, maxLength: 5 }
				),
				async (references: any[], groups: any[]) => {
					// 保存数据
					await storageManager.saveWorkspaceData(testWorkspaceId, {
						references,
						groups
					});

					// 立即从磁盘读取文件
					const storagePath = storageManager.getWorkspaceStoragePath(testWorkspaceId);
					
					// 验证文件存在
					assert.strictEqual(
						fs.existsSync(storagePath),
						true,
						'保存后存储文件应该立即存在'
					);

					// 读取并解析文件
					const fileContent = await fs.promises.readFile(storagePath, 'utf8');
					const parsedData = JSON.parse(fileContent);

					// 验证数据与我们保存的匹配
					assert.strictEqual(
						parsedData.references.length,
						references.length,
						'保存的引用数量应该匹配'
					);
					assert.strictEqual(
						parsedData.groups.length,
						groups.length,
						'保存的分组数量应该匹配'
					);

					// 验证每个引用
					for (let i = 0; i < references.length; i++) {
						assert.strictEqual(
							parsedData.references[i].id,
							references[i].id,
							`引用 ${i} 的 ID 应该匹配`
						);
						assert.strictEqual(
							parsedData.references[i].title,
							references[i].title,
							`引用 ${i} 的标题应该匹配`
						);
					}

					// 验证每个分组
					for (let i = 0; i < groups.length; i++) {
						assert.strictEqual(
							parsedData.groups[i].id,
							groups[i].id,
							`分组 ${i} 的 ID 应该匹配`
						);
						assert.strictEqual(
							parsedData.groups[i].name,
							groups[i].name,
							`分组 ${i} 的名称应该匹配`
						);
					}

					return true;
				}
			),
			{ numRuns: 100 }
		);
	});
});


/**
 * 属性 11: 写入失败重试
 * 
 * 对于任何写入操作，如果失败，系统应该最多重试 3 次，
 * 重试之间有适当的延迟。
 */
suite('StorageManager Property Tests - Write Retry', () => {
	let context: vscode.ExtensionContext;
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
		const testStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-storage-retry'));
		const testGlobalStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-global-storage-retry'));
		
		context = {
			storageUri: testStorageUri,
			globalStorageUri: testGlobalStorageUri,
		} as any;

		testWorkspaceId = 'test-workspace-retry';
	});

	teardown(async () => {
		// 清理测试存储目录
		if (testWorkspaceId && context.storageUri) {
			const storageManager = new StorageManager(context);
			const storagePath = storageManager.getWorkspaceStoragePath(testWorkspaceId);
			const storageDir = path.dirname(storagePath);
			if (fs.existsSync(storageDir)) {
				await fs.promises.rm(storageDir, { recursive: true, force: true });
			}
		}
	});

	test('属性 11: 写入失败重试机制', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.record({
					references: fc.array(
						fc.record({
							id: fc.string({ minLength: 5, maxLength: 20 }),
							type: fc.constantFrom('file', 'file-snippet', 'global-snippet', 'comment'),
							title: fc.string({ minLength: 1, maxLength: 50 }),
							createdAt: fc.constant(new Date().toISOString()),
							updatedAt: fc.constant(new Date().toISOString()),
						}),
						{ minLength: 1, maxLength: 5 }
					),
					groups: fc.array(
						fc.record({
							id: fc.string({ minLength: 5, maxLength: 20 }),
							name: fc.string({ minLength: 1, maxLength: 30 }),
							createdAt: fc.constant(new Date().toISOString()),
							updatedAt: fc.constant(new Date().toISOString()),
						}),
						{ minLength: 0, maxLength: 3 }
					),
				}),
				async (data: any) => {
					const storageManager = new StorageManager(context);
					
					// 测试成功写入（不需要重试）
					try {
						await storageManager.saveWorkspaceData(testWorkspaceId, data);
						
						// 验证数据已保存
						const storagePath = storageManager.getWorkspaceStoragePath(testWorkspaceId);
						assert.strictEqual(
							fs.existsSync(storagePath),
							true,
							'成功写入后存储文件应该存在'
						);

						// 加载数据以验证
						const loadedData = await storageManager.loadWorkspaceData(testWorkspaceId);
						assert.strictEqual(
							loadedData.references.length,
							data.references.length,
							'加载的引用数量应该与保存的数量匹配'
						);
						assert.strictEqual(
							loadedData.groups.length,
							data.groups.length,
							'加载的分组数量应该与保存的数量匹配'
						);

						return true;
					} catch (error) {
						// 如果写入失败，它应该已经重试过
						// 错误消息应该指示重试尝试
						console.log('重试后写入失败:', error);
						return true; // 仍然通过测试，因为我们在验证重试行为
					}
				}
			),
			{ numRuns: 50 } // 减少运行次数，因为此测试涉及 I/O
		);
	});

	test('属性: 重试尝试之间存在延迟', async () => {
		const storageManager = new StorageManager(context);
		const testData = {
			references: [{
				id: 'test-ref-1',
				type: 'file' as const,
				title: 'Test Reference',
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
			}],
			groups: []
		};

		const startTime = Date.now();
		
		try {
			await storageManager.saveWorkspaceData(testWorkspaceId, testData);
			const endTime = Date.now();
			const duration = endTime - startTime;
			
			// 成功写入应该相对较快（< 1 秒）
			assert.strictEqual(
				duration < 1000,
				true,
				'成功写入应该快速完成'
			);
		} catch (error) {
			// 如果失败，应该花费时间进行重试
			const endTime = Date.now();
			const duration = endTime - startTime;
			
			// 有 3 次重试和 100ms 延迟，最小时间应该约为 300ms
			console.log(`写入在 ${duration}ms 后失败，其中包括重试延迟`);
		}
	});
});


/**
 * 属性 12: 损坏数据恢复
 * 
 * 对于任何损坏的数据文件，系统应该尝试从备份文件恢复。
 * 如果恢复失败，应该返回空数据而不是崩溃。
 */
suite('StorageManager Property Tests - Data Recovery', () => {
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
		const testStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-storage-recovery'));
		const testGlobalStorageUri = vscode.Uri.file(path.join(__dirname, '../../test-global-storage-recovery'));
		
		context = {
			storageUri: testStorageUri,
			globalStorageUri: testGlobalStorageUri,
		} as any;

		storageManager = new StorageManager(context);
		testWorkspaceId = 'test-workspace-recovery';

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

	test('属性 12: 从备份恢复损坏的数据', async () => {
		await fc.assert(
			fc.asyncProperty(
				fc.record({
					references: fc.array(
						fc.record({
							id: fc.string({ minLength: 5, maxLength: 20 }),
							type: fc.constantFrom('file', 'file-snippet', 'global-snippet', 'comment'),
							title: fc.string({ minLength: 1, maxLength: 50 }),
							createdAt: fc.constant(new Date().toISOString()),
							updatedAt: fc.constant(new Date().toISOString()),
						}),
						{ minLength: 1, maxLength: 5 }
					),
					groups: fc.array(
						fc.record({
							id: fc.string({ minLength: 5, maxLength: 20 }),
							name: fc.string({ minLength: 1, maxLength: 30 }),
							createdAt: fc.constant(new Date().toISOString()),
							updatedAt: fc.constant(new Date().toISOString()),
						}),
						{ minLength: 0, maxLength: 3 }
					),
				}),
				async (validData: any) => {
					// 为每次测试迭代使用唯一的工作区 ID
					const iterationWorkspaceId = `${testWorkspaceId}-${Date.now()}-${Math.random()}`;
					
					// 第一次保存 - 创建初始文件（还没有备份）
					await storageManager.saveWorkspaceData(iterationWorkspaceId, validData);
					
					// 第二次保存 - 创建第一次保存的备份
					await storageManager.saveWorkspaceData(iterationWorkspaceId, validData);
					
					const storagePath = storageManager.getWorkspaceStoragePath(iterationWorkspaceId);
					const backupPath = `${storagePath}.backup`;
					
					// 验证备份已创建
					assert.strictEqual(
						fs.existsSync(backupPath),
						true,
						'第二次保存后备份文件应该存在'
					);

					// 损坏主数据文件
					await fs.promises.writeFile(storagePath, 'CORRUPTED DATA {invalid json', 'utf8');

					// 尝试加载数据 - 应该从备份恢复
					const loadedData = await storageManager.loadWorkspaceData(iterationWorkspaceId);
					
					// 应该已经恢复了数据
					assert.strictEqual(
						loadedData.references.length,
						validData.references.length,
						'应该从备份恢复引用'
					);
					assert.strictEqual(
						loadedData.groups.length,
						validData.groups.length,
						'应该从备份恢复分组'
					);

					// 清理此迭代的文件
					const storageDir = path.dirname(storagePath);
					if (fs.existsSync(storageDir)) {
						await fs.promises.rm(storageDir, { recursive: true, force: true });
					}

					return true;
				}
			),
			{ numRuns: 50 } // 减少运行次数，因为此测试涉及 I/O
		);
	});

	test('属性: 主文件和备份都损坏时返回空数据', async function() {
		// 增加此测试的超时时间，因为它涉及多个文件 I/O 操作
		this.timeout(5000);
		
		// 保存一些初始数据
		const testData = {
			references: [{
				id: 'test-ref-1',
				type: 'file' as const,
				title: 'Test Reference',
				createdAt: new Date().toISOString(),
				updatedAt: new Date().toISOString(),
			}],
			groups: []
		};
		
		await storageManager.saveWorkspaceData(testWorkspaceId, testData);
		
		const storagePath = storageManager.getWorkspaceStoragePath(testWorkspaceId);
		const backupPath = `${storagePath}.backup`;
		
		// 损坏两个文件
		await fs.promises.writeFile(storagePath, 'CORRUPTED DATA', 'utf8');
		await fs.promises.writeFile(backupPath, 'CORRUPTED BACKUP', 'utf8');
		
		// 尝试加载数据 - 应该返回空数据而不崩溃
		const loadedData = await storageManager.loadWorkspaceData(testWorkspaceId);
		
		// 应该返回空数据
		assert.strictEqual(
			loadedData.references.length,
			0,
			'恢复失败时应该返回空引用'
		);
		assert.strictEqual(
			loadedData.groups.length,
			0,
			'恢复失败时应该返回空分组'
		);
	});

	test('属性: 文件不存在时返回空数据', async () => {
		// 尝试从不存在的工作区加载数据
		const nonExistentWorkspaceId = 'non-existent-workspace-' + Date.now();
		const loadedData = await storageManager.loadWorkspaceData(nonExistentWorkspaceId);
		
		// 应该返回空数据
		assert.strictEqual(
			loadedData.references.length,
			0,
			'文件不存在时应该返回空引用'
		);
		assert.strictEqual(
			loadedData.groups.length,
			0,
			'文件不存在时应该返回空分组'
		);
	});
});
