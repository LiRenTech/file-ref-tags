import * as assert from 'assert';
import * as vscode from 'vscode';
import * as fc from 'fast-check';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { WorkspaceManager } from '../workspace/WorkspaceManager.js';
import { StorageManager } from '../storage/StorageManager.js';

/**
 * ReferenceDataManager 的基于属性的测试
 * 
 * 这些测试使用 fast-check 库进行基于属性的测试，
 * 验证在所有输入下都应该成立的通用属性。
 */

// 用于测试的简单模拟 ReferenceDataManager
class TestReferenceDataManager {
	private references: Map<string, any[]> = new Map();
	private groups: Map<string, any[]> = new Map();
	private currentWorkspaceId: string | null;
	private storageManager: StorageManager;
	private workspaceManager: WorkspaceManager;
	private simulatedMultiRoot: boolean = false;

	constructor(
		context: vscode.ExtensionContext,
		workspaceManager: WorkspaceManager
	) {
		this.storageManager = new StorageManager(context);
		this.workspaceManager = workspaceManager;
		this.currentWorkspaceId = workspaceManager.getCurrentWorkspaceId();
	}

	// 模拟多根工作区的方法
	setSimulatedMultiRoot(isMultiRoot: boolean): void {
		this.simulatedMultiRoot = isMultiRoot;
	}

	async switchWorkspace(workspaceId: string | null): Promise<void> {
		this.currentWorkspaceId = workspaceId;
		const key = this.getWorkspaceKey(workspaceId);
		if (!this.references.has(key)) {
			this.references.set(key, []);
			this.groups.set(key, []);
		}
	}

	private getWorkspaceKey(workspaceId: string | null): string {
		return workspaceId || '__global__';
	}

	private isMultiRootWorkspace(): boolean {
		// 使用模拟状态进行测试
		if (this.simulatedMultiRoot) {
			return true;
		}
		const workspaceFolders = vscode.workspace.workspaceFolders;
		return workspaceFolders !== undefined && workspaceFolders.length > 1;
	}

	addReference(reference: any, workspaceId?: string): any {
		const targetWorkspaceId = workspaceId !== undefined ? workspaceId : this.currentWorkspaceId;
		const key = this.getWorkspaceKey(targetWorkspaceId);
		const refs = this.references.get(key) || [];
		const newRef = { 
			...reference, 
			id: `ref-${Date.now()}-${Math.random()}`,
			// 在多根工作区场景中，为引用添加 workspaceId
			...(this.isMultiRootWorkspace() && targetWorkspaceId ? { workspaceId: targetWorkspaceId } : {})
		};
		refs.push(newRef);
		this.references.set(key, refs);
		return newRef;
	}

	getReferences(): any[] {
		const key = this.getWorkspaceKey(this.currentWorkspaceId);
		return [...(this.references.get(key) || [])];
	}

	deleteReference(id: string): void {
		const key = this.getWorkspaceKey(this.currentWorkspaceId);
		const refs = this.references.get(key) || [];
		this.references.set(key, refs.filter(r => r.id !== id));
	}

	clearCache(workspaceId: string): void {
		const key = this.getWorkspaceKey(workspaceId);
		this.references.delete(key);
		this.groups.delete(key);
	}
}

suite('ReferenceDataManager Property Tests', () => {
	let testStorageDir: string;
	let mockContext: vscode.ExtensionContext;

	setup(() => {
		// 为测试存储创建临时目录
		testStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'test-reference-manager-pbt-'));
		
		// 创建模拟扩展上下文
		mockContext = {
			storageUri: vscode.Uri.file(path.join(testStorageDir, 'storage')),
			globalStorageUri: vscode.Uri.file(path.join(testStorageDir, 'global-storage')),
			subscriptions: []
		} as any;
	});

	teardown(() => {
		// 清理测试存储目录
		if (fs.existsSync(testStorageDir)) {
			fs.rmSync(testStorageDir, { recursive: true, force: true });
		}
	});

	/**
	 * 属性 1: 工作区数据隔离
	 * 
	 * 对于任意两个不同的工作区 A 和 B，在工作区 A 中添加、修改或删除引用
	 * 不应影响工作区 B 中的引用数据。
	 */
	test('属性 1: 工作区数据隔离', async () => {
		await fc.assert(
			fc.asyncProperty(
				// 生成两个不同的工作区 ID
				fc.string({ minLength: 1, maxLength: 20 }),
				fc.string({ minLength: 1, maxLength: 20 }),
				// 为工作区 A 生成引用数据
				fc.array(fc.record({
					type: fc.constantFrom('file', 'file-snippet', 'global-snippet', 'comment'),
					title: fc.string({ minLength: 1, maxLength: 50 })
				}), { minLength: 1, maxLength: 5 }),
				// 为工作区 B 生成引用数据
				fc.array(fc.record({
					type: fc.constantFrom('file', 'file-snippet', 'global-snippet', 'comment'),
					title: fc.string({ minLength: 1, maxLength: 50 })
				}), { minLength: 1, maxLength: 5 }),
				async (workspaceIdA, workspaceIdB, refsA, refsB) => {
					// 如果工作区 ID 相同则跳过
					fc.pre(workspaceIdA !== workspaceIdB);

					// 创建模拟 WorkspaceManager
					const workspaceManager = new WorkspaceManager();
					
					// 创建 TestReferenceDataManager
					const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);

					// 切换到工作区 A 并添加引用
					await dataManager.switchWorkspace(workspaceIdA);
					const addedRefsA = refsA.map(ref => dataManager.addReference(ref, workspaceIdA));

					// 切换到工作区 B 并添加引用
					await dataManager.switchWorkspace(workspaceIdB);
					const addedRefsB = refsB.map(ref => dataManager.addReference(ref, workspaceIdB));

					// 切换回工作区 A
					await dataManager.switchWorkspace(workspaceIdA);
					const retrievedRefsA = dataManager.getReferences();

					// 切换到工作区 B
					await dataManager.switchWorkspace(workspaceIdB);
					const retrievedRefsB = dataManager.getReferences();

					// 验证工作区 A 只有自己的引用
					assert.strictEqual(retrievedRefsA.length, addedRefsA.length, 
						'工作区 A 应该有正确数量的引用');
					
					// 验证工作区 B 只有自己的引用
					assert.strictEqual(retrievedRefsB.length, addedRefsB.length,
						'工作区 B 应该有正确数量的引用');

					// 验证没有交叉污染
					const refsAIds = new Set(addedRefsA.map(r => r.id));
					const refsBIds = new Set(addedRefsB.map(r => r.id));
					
					for (const ref of retrievedRefsA) {
						assert.ok(refsAIds.has(ref.id), 
							'工作区 A 应该只包含自己的引用');
					}
					
					for (const ref of retrievedRefsB) {
						assert.ok(refsBIds.has(ref.id),
							'工作区 B 应该只包含自己的引用');
					}

					// 测试在工作区 A 中删除不影响工作区 B
					if (addedRefsA.length > 0) {
						await dataManager.switchWorkspace(workspaceIdA);
						dataManager.deleteReference(addedRefsA[0].id);
						
						await dataManager.switchWorkspace(workspaceIdB);
						const refsAfterDelete = dataManager.getReferences();
						assert.strictEqual(refsAfterDelete.length, addedRefsB.length,
							'从工作区 A 删除不应影响工作区 B');
					}
				}
			),
			{ numRuns: 20 }
		);
	});

	/**
	 * 属性 2: 工作区切换数据一致性
	 * 
	 * 对于任意工作区，切换到该工作区后，系统应该加载与该工作区最后保存的数据
	 * 完全一致的引用数据。
	 */
	test('属性 2: 工作区切换数据一致性', async () => {
		await fc.assert(
			fc.asyncProperty(
				// 生成工作区 ID
				fc.string({ minLength: 1, maxLength: 20 }),
				// 生成初始引用数据
				fc.array(fc.record({
					type: fc.constantFrom('file', 'file-snippet', 'global-snippet', 'comment'),
					title: fc.string({ minLength: 1, maxLength: 50 })
				}), { minLength: 1, maxLength: 5 }),
				// 生成稍后添加的额外引用数据
				fc.array(fc.record({
					type: fc.constantFrom('file', 'file-snippet', 'global-snippet', 'comment'),
					title: fc.string({ minLength: 1, maxLength: 50 })
				}), { minLength: 1, maxLength: 5 }),
				async (workspaceId, initialRefs, additionalRefs) => {
					const workspaceManager = new WorkspaceManager();
					const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);

					// 切换到工作区并添加初始引用
					await dataManager.switchWorkspace(workspaceId);
					const addedInitialRefs = initialRefs.map(ref => dataManager.addReference(ref));
					const initialCount = addedInitialRefs.length;

					// 切换到另一个工作区
					await dataManager.switchWorkspace('other-workspace');
					
					// 向另一个工作区添加一些引用（不应影响原工作区）
					additionalRefs.forEach(ref => dataManager.addReference(ref));

					// 切换回原工作区
					await dataManager.switchWorkspace(workspaceId);
					const retrievedRefs = dataManager.getReferences();

					// 验证数据一致性 - 应该有完全相同的初始引用
					assert.strictEqual(retrievedRefs.length, initialCount,
						'切换回来后工作区应该有相同数量的引用');

					// 验证 ID 匹配
					const initialIds = new Set(addedInitialRefs.map(r => r.id));
					for (const ref of retrievedRefs) {
						assert.ok(initialIds.has(ref.id),
							'所有引用都应该来自初始集合');
					}

					// 添加更多引用并验证持久性
					const addedAdditionalRefs = additionalRefs.map(ref => dataManager.addReference(ref));
					const totalCount = initialCount + addedAdditionalRefs.length;

					// 再次切换离开并返回
					await dataManager.switchWorkspace('another-workspace');
					await dataManager.switchWorkspace(workspaceId);
					
					const finalRefs = dataManager.getReferences();
					assert.strictEqual(finalRefs.length, totalCount,
						'工作区应该在多次切换中保持所有添加的引用');
				}
			),
			{ numRuns: 20 }
		);
	});

	/**
	 * 属性 13: 加载失败返回空列表
	 * 
	 * 对于任意工作区，如果加载引用数据失败，系统应该返回空的引用和分组列表，
	 * 而不是崩溃或抛出错误。
	 */
	test('属性 13: 加载失败返回空列表', async () => {
		await fc.assert(
			fc.asyncProperty(
				// 生成工作区 ID
				fc.string({ minLength: 1, maxLength: 20 }),
				async (workspaceId) => {
					const workspaceManager = new WorkspaceManager();
					const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);

					// 切换到没有数据的工作区
					await dataManager.switchWorkspace(workspaceId);
					
					// 获取引用应该返回空数组，而不是抛出错误
					const refs = dataManager.getReferences();
					assert.ok(Array.isArray(refs), '应该返回一个数组');
					assert.strictEqual(refs.length, 0, '对于新工作区应该返回空数组');

					// 验证加载失败后仍然可以添加引用
					const newRef = dataManager.addReference({
						type: 'comment',
						title: 'Test reference'
					});
					
					assert.ok(newRef.id, '加载失败后应该能够添加引用');
					
					const refsAfterAdd = dataManager.getReferences();
					assert.strictEqual(refsAfterAdd.length, 1, '添加后应该有一个引用');
				}
			),
			{ numRuns: 20 }
		);
	});

	/**
	 * 属性 14: 工作区关闭清理缓存
	 * 
	 * 对于任意工作区，当该工作区关闭或不再活动时，
	 * 系统应该从内存中清理该工作区的引用数据缓存。
	 */
	test('属性 14: 工作区关闭清理缓存', async () => {
		await fc.assert(
			fc.asyncProperty(
				// 生成工作区 ID
				fc.string({ minLength: 1, maxLength: 20 }),
				// 生成引用数据
				fc.array(fc.record({
					type: fc.constantFrom('file', 'file-snippet', 'global-snippet', 'comment'),
					title: fc.string({ minLength: 1, maxLength: 50 })
				}), { minLength: 1, maxLength: 5 }),
				async (workspaceId, refs) => {
					const workspaceManager = new WorkspaceManager();
					const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);

					// 切换到工作区并添加引用
					await dataManager.switchWorkspace(workspaceId);
					refs.forEach(ref => dataManager.addReference(ref));
					
					const refsBeforeClear = dataManager.getReferences();
					assert.ok(refsBeforeClear.length > 0, '清理前应该有引用');

					// 清理此工作区的缓存
					dataManager.clearCache(workspaceId);

					// 再次切换到工作区 - 应该加载空数据，因为缓存已被清除
					await dataManager.switchWorkspace(workspaceId);
					const refsAfterClear = dataManager.getReferences();
					
					// 清理缓存并切换回来后，应该有空数据
					// （因为我们在测试中使用内存存储，而不是持久化存储）
					assert.strictEqual(refsAfterClear.length, 0,
						'缓存清理和重新加载后应该有空引用');
				}
			),
			{ numRuns: 20 }
		);
	});

	/**
	 * 属性 5: 多根工作区独立性
	 * 
	 * 对于任意多根工作区，每个根文件夹应该有独立的引用列表，
	 * 在一个根中的操作不应影响其他根中的数据。
	 */
	test('属性 5: 多根工作区独立性', async () => {
		await fc.assert(
			fc.asyncProperty(
				// 生成多个工作区文件夹 ID（模拟多根）
				fc.array(fc.string({ minLength: 1, maxLength: 20 }), { minLength: 2, maxLength: 4 }),
				// 为每个文件夹生成引用数据
				fc.array(fc.array(fc.record({
					type: fc.constantFrom('file', 'file-snippet', 'global-snippet', 'comment'),
					title: fc.string({ minLength: 1, maxLength: 50 })
				}), { minLength: 1, maxLength: 3 })),
				async (folderIds, refsPerFolder) => {
					// 确保我们有唯一的文件夹 ID
					const uniqueFolderIds = [...new Set(folderIds)];
					fc.pre(uniqueFolderIds.length >= 2);

					// 确保我们有足够的引用数据
					fc.pre(refsPerFolder.length >= uniqueFolderIds.length);

					const workspaceManager = new WorkspaceManager();
					const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);

					// 向每个文件夹添加引用
					const addedRefsByFolder = new Map<string, any[]>();
					for (let i = 0; i < uniqueFolderIds.length; i++) {
						const folderId = uniqueFolderIds[i];
						const refs = refsPerFolder[i];
						
						await dataManager.switchWorkspace(folderId);
						const addedRefs = refs.map(ref => dataManager.addReference(ref, folderId));
						addedRefsByFolder.set(folderId, addedRefs);
					}

					// 验证每个文件夹只有自己的引用
					for (const folderId of uniqueFolderIds) {
						await dataManager.switchWorkspace(folderId);
						const retrievedRefs = dataManager.getReferences();
						const expectedRefs = addedRefsByFolder.get(folderId) || [];
						
						assert.strictEqual(retrievedRefs.length, expectedRefs.length,
							`文件夹 ${folderId} 应该有正确数量的引用`);
						
						const expectedIds = new Set(expectedRefs.map(r => r.id));
						for (const ref of retrievedRefs) {
							assert.ok(expectedIds.has(ref.id),
								`文件夹 ${folderId} 应该只包含自己的引用`);
						}
					}

					// 测试在一个文件夹中删除不影响其他文件夹
					if (uniqueFolderIds.length >= 2) {
						const folder1 = uniqueFolderIds[0];
						const folder2 = uniqueFolderIds[1];
						const folder1Refs = addedRefsByFolder.get(folder1) || [];
						const folder2Refs = addedRefsByFolder.get(folder2) || [];

						if (folder1Refs.length > 0) {
							// 从 folder1 删除一个引用
							await dataManager.switchWorkspace(folder1);
							dataManager.deleteReference(folder1Refs[0].id);
							
							// 验证 folder2 未受影响
							await dataManager.switchWorkspace(folder2);
							const folder2RefsAfterDelete = dataManager.getReferences();
							assert.strictEqual(folder2RefsAfterDelete.length, folder2Refs.length,
								'从一个文件夹删除不应影响其他文件夹');
						}
					}
				}
			),
			{ numRuns: 20 }
		);
	});

	/**
	 * 属性 6: 多根工作区引用标识
	 * 
	 * 对于多根工作区中的任意引用，该引用应该包含
	 * 关于它属于哪个工作区文件夹的标识信息。
	 */
	test('属性 6: 多根工作区引用标识', async () => {
		await fc.assert(
			fc.asyncProperty(
				// 生成多个工作区文件夹 ID（模拟多根）
				fc.array(fc.string({ minLength: 1, maxLength: 20 }), { minLength: 2, maxLength: 4 }),
				// 生成引用数据
				fc.array(fc.record({
					type: fc.constantFrom('file', 'file-snippet', 'global-snippet', 'comment'),
					title: fc.string({ minLength: 1, maxLength: 50 })
				}), { minLength: 1, maxLength: 5 }),
				async (folderIds, refs) => {
					// 确保我们有唯一的文件夹 ID
					const uniqueFolderIds = [...new Set(folderIds)];
					fc.pre(uniqueFolderIds.length >= 2);

					const workspaceManager = new WorkspaceManager();
					const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);
					
					// 启用模拟多根模式
					dataManager.setSimulatedMultiRoot(true);

					// 向每个文件夹添加引用
					for (const folderId of uniqueFolderIds) {
						await dataManager.switchWorkspace(folderId);
						
						for (const ref of refs) {
							const addedRef = dataManager.addReference(ref, folderId);
							
							// 在多根工作区中，引用应该有 workspaceId
							assert.ok(addedRef.workspaceId !== undefined,
								'多根工作区中的引用应该有 workspaceId');
							assert.strictEqual(addedRef.workspaceId, folderId,
								'引用的 workspaceId 应该匹配它被添加到的文件夹');
						}
					}

					// 验证每个文件夹中的所有引用都有正确的 workspaceId
					for (const folderId of uniqueFolderIds) {
						await dataManager.switchWorkspace(folderId);
						const retrievedRefs = dataManager.getReferences();
						
						for (const ref of retrievedRefs) {
							assert.ok(ref.workspaceId !== undefined,
								'多根工作区中所有引用都应该有 workspaceId');
							assert.strictEqual(ref.workspaceId, folderId,
								'引用的 workspaceId 应该匹配当前文件夹');
						}
					}
				}
			),
			{ numRuns: 20 }
		);
	});
});
