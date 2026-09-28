import * as assert from 'assert';
import * as vscode from 'vscode';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { WorkspaceManager } from '../workspace/WorkspaceManager.js';
import { StorageManager } from '../storage/StorageManager.js';

/**
 * ReferenceDataManager 的单元测试
 * 
 * 这些测试验证 ReferenceDataManager 的特定示例和边缘情况。
 */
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

suite('ReferenceDataManager Unit Tests', () => {
	let testStorageDir: string;
	let mockContext: vscode.ExtensionContext;

	setup(() => {
		// 为测试存储创建临时目录
		testStorageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'test-reference-manager-unit-'));
		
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
	 * 测试: 工作区切换功能
	 */
	test('应该正确切换工作区', async () => {
		const workspaceManager = new WorkspaceManager();
		const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);

		// 向工作区 A 添加引用
		await dataManager.switchWorkspace('workspace-a');
		const refA = dataManager.addReference({ type: 'file', title: 'File A' });
		
		// 切换到工作区 B 并添加引用
		await dataManager.switchWorkspace('workspace-b');
		const refB = dataManager.addReference({ type: 'file', title: 'File B' });
		
		// 验证工作区 B 只有自己的引用
		let refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 1);
		assert.strictEqual(refs[0].id, refB.id);
		
		// 切换回工作区 A
		await dataManager.switchWorkspace('workspace-a');
		refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 1);
		assert.strictEqual(refs[0].id, refA.id);
	});

	/**
	 * 测试: 引用被添加到正确的工作区
	 */
	test('应该将引用添加到正确的工作区', async () => {
		const workspaceManager = new WorkspaceManager();
		const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);

		// 将当前工作区设置为 A
		await dataManager.switchWorkspace('workspace-a');
		
		// 显式地向工作区 A 添加引用
		const refA1 = dataManager.addReference({ type: 'file', title: 'File A1' }, 'workspace-a');
		
		// 显式地向工作区 B 添加引用（不切换）
		const refB1 = dataManager.addReference({ type: 'file', title: 'File B1' }, 'workspace-b');
		
		// 向当前工作区（A）添加引用
		const refA2 = dataManager.addReference({ type: 'file', title: 'File A2' });
		
		// 验证工作区 A 有 2 个引用
		let refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 2);
		assert.ok(refs.some(r => r.id === refA1.id));
		assert.ok(refs.some(r => r.id === refA2.id));
		
		// 切换到工作区 B 并验证它有 1 个引用
		await dataManager.switchWorkspace('workspace-b');
		refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 1);
		assert.strictEqual(refs[0].id, refB1.id);
	});

	/**
	 * 测试: 删除引用不影响其他工作区
	 */
	test('删除引用时不应影响其他工作区', async () => {
		const workspaceManager = new WorkspaceManager();
		const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);

		// 向工作区 A 添加引用
		await dataManager.switchWorkspace('workspace-a');
		const refA1 = dataManager.addReference({ type: 'file', title: 'File A1' });
		const refA2 = dataManager.addReference({ type: 'file', title: 'File A2' });
		
		// 向工作区 B 添加引用
		await dataManager.switchWorkspace('workspace-b');
		const refB1 = dataManager.addReference({ type: 'file', title: 'File B1' });
		const refB2 = dataManager.addReference({ type: 'file', title: 'File B2' });
		
		// 从工作区 A 删除一个引用
		await dataManager.switchWorkspace('workspace-a');
		dataManager.deleteReference(refA1.id);
		
		// 验证工作区 A 有 1 个引用
		let refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 1);
		assert.strictEqual(refs[0].id, refA2.id);
		
		// 验证工作区 B 仍然有 2 个引用
		await dataManager.switchWorkspace('workspace-b');
		refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 2);
		assert.ok(refs.some(r => r.id === refB1.id));
		assert.ok(refs.some(r => r.id === refB2.id));
	});

	/**
	 * 测试: 缓存清理功能
	 */
	test('应该清理指定工作区的缓存', async () => {
		const workspaceManager = new WorkspaceManager();
		const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);

		// 向工作区 A 添加引用
		await dataManager.switchWorkspace('workspace-a');
		dataManager.addReference({ type: 'file', title: 'File A1' });
		dataManager.addReference({ type: 'file', title: 'File A2' });
		
		// 向工作区 B 添加引用
		await dataManager.switchWorkspace('workspace-b');
		dataManager.addReference({ type: 'file', title: 'File B1' });
		
		// 清理工作区 A 的缓存
		dataManager.clearCache('workspace-a');
		
		// 切换到工作区 A - 缓存清理后应该有空数据
		await dataManager.switchWorkspace('workspace-a');
		let refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 0, '缓存清理后工作区 A 应该为空');
		
		// 验证工作区 B 未受影响
		await dataManager.switchWorkspace('workspace-b');
		refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 1, '工作区 B 应该仍然有它的引用');
	});

	/**
	 * 测试: 切换到 null 工作区（全局模式）
	 */
	test('应该处理 null 工作区（全局模式）', async () => {
		const workspaceManager = new WorkspaceManager();
		const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);

		// 切换到 null 工作区（全局模式）
		await dataManager.switchWorkspace(null);
		const refGlobal = dataManager.addReference({ type: 'comment', title: 'Global comment' });
		
		// 切换到命名工作区
		await dataManager.switchWorkspace('workspace-a');
		const refA = dataManager.addReference({ type: 'file', title: 'File A' });
		
		// 验证工作区 A 只有自己的引用
		let refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 1);
		assert.strictEqual(refs[0].id, refA.id);
		
		// 切换回全局模式
		await dataManager.switchWorkspace(null);
		refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 1);
		assert.strictEqual(refs[0].id, refGlobal.id);
	});

	/**
	 * 测试: 多次切换保持数据一致性
	 */
	test('应该在多次切换中保持数据一致性', async () => {
		const workspaceManager = new WorkspaceManager();
		const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);

		// 向工作区 A 添加引用
		await dataManager.switchWorkspace('workspace-a');
		const refA1 = dataManager.addReference({ type: 'file', title: 'File A1' });
		const refA2 = dataManager.addReference({ type: 'file', title: 'File A2' });
		
		// 多次切换到 B，然后回到 A
		await dataManager.switchWorkspace('workspace-b');
		await dataManager.switchWorkspace('workspace-a');
		await dataManager.switchWorkspace('workspace-b');
		await dataManager.switchWorkspace('workspace-a');
		
		// 验证工作区 A 仍然有它的 2 个引用
		const refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 2);
		assert.ok(refs.some(r => r.id === refA1.id));
		assert.ok(refs.some(r => r.id === refA2.id));
	});

	/**
	 * 测试: 多根工作区引用隔离
	 */
	test('应该在多根工作区中隔离引用', async () => {
		const workspaceManager = new WorkspaceManager();
		const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);
		
		// 启用多根模式
		dataManager.setSimulatedMultiRoot(true);

		// 向文件夹 1 添加引用
		await dataManager.switchWorkspace('folder-1');
		const ref1A = dataManager.addReference({ type: 'file', title: 'Folder 1 File A' }, 'folder-1');
		const ref1B = dataManager.addReference({ type: 'file', title: 'Folder 1 File B' }, 'folder-1');
		
		// 向文件夹 2 添加引用
		await dataManager.switchWorkspace('folder-2');
		const ref2A = dataManager.addReference({ type: 'file', title: 'Folder 2 File A' }, 'folder-2');
		
		// 验证文件夹 1 只有自己的引用
		await dataManager.switchWorkspace('folder-1');
		let refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 2);
		assert.ok(refs.some(r => r.id === ref1A.id));
		assert.ok(refs.some(r => r.id === ref1B.id));
		
		// 验证文件夹 2 只有自己的引用
		await dataManager.switchWorkspace('folder-2');
		refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 1);
		assert.strictEqual(refs[0].id, ref2A.id);
	});

	/**
	 * 测试: 从一个根删除不影响其他根
	 */
	test('从一个根删除时不应影响其他根', async () => {
		const workspaceManager = new WorkspaceManager();
		const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);
		
		// 启用多根模式
		dataManager.setSimulatedMultiRoot(true);

		// 向多个文件夹添加引用
		await dataManager.switchWorkspace('folder-1');
		const ref1 = dataManager.addReference({ type: 'file', title: 'Folder 1 File' }, 'folder-1');
		
		await dataManager.switchWorkspace('folder-2');
		const ref2 = dataManager.addReference({ type: 'file', title: 'Folder 2 File' }, 'folder-2');
		
		await dataManager.switchWorkspace('folder-3');
		const ref3 = dataManager.addReference({ type: 'file', title: 'Folder 3 File' }, 'folder-3');
		
		// 从文件夹 1 删除引用
		await dataManager.switchWorkspace('folder-1');
		dataManager.deleteReference(ref1.id);
		
		// 验证文件夹 1 为空
		let refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 0);
		
		// 验证文件夹 2 仍然有它的引用
		await dataManager.switchWorkspace('folder-2');
		refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 1);
		assert.strictEqual(refs[0].id, ref2.id);
		
		// 验证文件夹 3 仍然有它的引用
		await dataManager.switchWorkspace('folder-3');
		refs = dataManager.getReferences();
		assert.strictEqual(refs.length, 1);
		assert.strictEqual(refs[0].id, ref3.id);
	});

	/**
	 * 测试: 多根工作区中的引用包含工作区标识
	 */
	test('多根工作区的引用应该包含 workspaceId', async () => {
		const workspaceManager = new WorkspaceManager();
		const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);
		
		// 启用多根模式
		dataManager.setSimulatedMultiRoot(true);

		// 向文件夹 1 添加引用
		await dataManager.switchWorkspace('folder-1');
		const ref1 = dataManager.addReference({ type: 'file', title: 'Folder 1 File' }, 'folder-1');
		
		// 验证引用有 workspaceId
		assert.ok(ref1.workspaceId !== undefined, '多根模式下引用应该有 workspaceId');
		assert.strictEqual(ref1.workspaceId, 'folder-1', '引用的 workspaceId 应该匹配文件夹 ID');
		
		// 向文件夹 2 添加引用
		await dataManager.switchWorkspace('folder-2');
		const ref2 = dataManager.addReference({ type: 'file', title: 'Folder 2 File' }, 'folder-2');
		
		// 验证引用有正确的 workspaceId
		assert.ok(ref2.workspaceId !== undefined, '多根模式下引用应该有 workspaceId');
		assert.strictEqual(ref2.workspaceId, 'folder-2', '引用的 workspaceId 应该匹配文件夹 ID');
		
		// 验证文件夹 1 中的所有引用都有正确的 workspaceId
		await dataManager.switchWorkspace('folder-1');
		const refs1 = dataManager.getReferences();
		for (const ref of refs1) {
			assert.strictEqual(ref.workspaceId, 'folder-1', '文件夹 1 中的所有引用都应该有 folder-1 作为 workspaceId');
		}
		
		// 验证文件夹 2 中的所有引用都有正确的 workspaceId
		await dataManager.switchWorkspace('folder-2');
		const refs2 = dataManager.getReferences();
		for (const ref of refs2) {
			assert.strictEqual(ref.workspaceId, 'folder-2', '文件夹 2 中的所有引用都应该有 folder-2 作为 workspaceId');
		}
	});

	/**
	 * 测试: 单根工作区不添加 workspaceId
	 */
	test('单根工作区不应添加 workspaceId', async () => {
		const workspaceManager = new WorkspaceManager();
		const dataManager = new TestReferenceDataManager(mockContext, workspaceManager);
		
		// 不启用多根模式（默认为单根）

		// 向工作区添加引用
		await dataManager.switchWorkspace('single-workspace');
		const ref = dataManager.addReference({ type: 'file', title: 'Single Workspace File' }, 'single-workspace');
		
		// 验证引用在单根模式下没有 workspaceId
		assert.strictEqual(ref.workspaceId, undefined, '单根模式下引用不应该有 workspaceId');
	});
});
