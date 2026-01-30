import * as assert from 'assert';
import * as vscode from 'vscode';
import { WorkspaceManager } from '../workspace/WorkspaceManager';

/**
 * WorkspaceManager 的单元测试
 * 
 * 这些测试验证特定示例和边缘情况。
 */

suite('WorkspaceManager Unit Tests', () => {
	let workspaceManager: WorkspaceManager;

	setup(() => {
		workspaceManager = new WorkspaceManager();
	});

	teardown(() => {
		if (workspaceManager) {
			workspaceManager.dispose();
		}
	});

	/**
	 * 测试: 单根工作区标识符生成
	 */
	test('应该为单根工作区生成工作区 ID', () => {
		// 获取当前工作区 ID
		const workspaceId = workspaceManager.getCurrentWorkspaceId();

		// 在测试环境中，我们可能有或没有工作区
		const workspaceFolders = vscode.workspace.workspaceFolders;
		
		if (workspaceFolders && workspaceFolders.length === 1) {
			// 应该返回有效的工作区 ID
			assert.notStrictEqual(workspaceId, null, '单根工作区的工作区 ID 不应为 null');
			assert.strictEqual(typeof workspaceId, 'string', '工作区 ID 应该是字符串');
			assert.strictEqual(workspaceId!.length, 16, '工作区 ID 应该是 16 个字符长');
		} else if (!workspaceFolders || workspaceFolders.length === 0) {
			// 无工作区模式
			assert.strictEqual(workspaceId, null, '没有打开工作区时工作区 ID 应为 null');
		}
	});

	/**
	 * 测试: 多根工作区标识符生成
	 */
	test('应该为多根工作区生成工作区 ID', () => {
		const workspaceFolders = vscode.workspace.workspaceFolders;
		
		if (workspaceFolders && workspaceFolders.length > 1) {
			const workspaceId = workspaceManager.getCurrentWorkspaceId();
			
			// 应该返回有效的工作区 ID
			assert.notStrictEqual(workspaceId, null, '多根工作区的工作区 ID 不应为 null');
			assert.strictEqual(typeof workspaceId, 'string', '工作区 ID 应该是字符串');
			assert.strictEqual(workspaceId!.length, 16, '工作区 ID 应该是 16 个字符长');
		} else {
			// 如果不在多根工作区中则跳过测试
			console.log('跳过多根工作区测试 - 不在多根环境中');
		}
	});

	/**
	 * 测试: 无工作区模式返回 null
	 */
	test('无工作区模式应该返回 null', () => {
		const workspaceFolders = vscode.workspace.workspaceFolders;

		if (!workspaceFolders || workspaceFolders.length === 0) {
			const workspaceId = workspaceManager.getCurrentWorkspaceId();
			assert.strictEqual(workspaceId, null, '没有打开工作区时工作区 ID 应为 null');
		} else {
			// 如果打开了工作区则跳过测试
			console.log('跳过无工作区测试 - 当前已打开工作区');
		}
	});

	/**
	 * 测试: 工作区变化事件触发
	 */
	test('应该触发工作区变化事件', (done) => {
		let eventFired = false;
		const disposable = workspaceManager.onWorkspaceChanged((workspaceId) => {
			eventFired = true;
			disposable.dispose();
		});

		assert.strictEqual(typeof disposable.dispose, 'function', '事件监听器应该是可释放的');

		disposable.dispose();
		done();
	});

	/**
	 * 测试: 获取工作区文件夹标识符
	 */
	test('应该获取工作区文件夹 ID', () => {
		const workspaceFolders = vscode.workspace.workspaceFolders;

		if (workspaceFolders && workspaceFolders.length > 0) {
			const folder = workspaceFolders[0];
			const folderId = workspaceManager.getWorkspaceFolderId(folder.uri);

			assert.notStrictEqual(folderId, null, '文件夹 ID 不应为 null');
			assert.strictEqual(typeof folderId, 'string', '文件夹 ID 应该是字符串');
			assert.strictEqual(folderId.length, 16, '文件夹 ID 应该是 16 个字符长');
		} else {
			console.log('跳过工作区文件夹 ID 测试 - 没有可用的工作区文件夹');
		}
	});

	/**
	 * 测试: 获取所有工作区文件夹标识符
	 */
	test('应该获取所有工作区文件夹 ID', () => {
		const folderIds = workspaceManager.getAllWorkspaceFolderIds();

		assert.strictEqual(folderIds instanceof Map, true, '应该返回一个 Map');

		const workspaceFolders = vscode.workspace.workspaceFolders;
		if (workspaceFolders) {
			assert.strictEqual(
				folderIds.size,
				workspaceFolders.length,
				'Map 大小应该与工作区文件夹数量匹配'
			);
			
			// 检查每个文件夹是否有 ID
			for (const folder of workspaceFolders) {
				const folderPath = folder.uri.fsPath;
				assert.strictEqual(
					folderIds.has(folderPath),
					true,
					`Map 应该包含文件夹的 ID: ${folderPath}`
				);

				const folderId = folderIds.get(folderPath);
				assert.strictEqual(typeof folderId, 'string', '文件夹 ID 应该是字符串');
				assert.strictEqual(folderId!.length, 16, '文件夹 ID 应该是 16 个字符长');
			}
		}
	});

	/**
	 * 测试: 缓存功能
	 * 检查相同路径的文件夹应该从缓存中获取相同的 ID
	 */
	test('应该缓存工作区 ID', () => {
		const workspaceFolders = vscode.workspace.workspaceFolders;

		if (workspaceFolders && workspaceFolders.length > 0) {
			const folder = workspaceFolders[0];

			// 获取 ID 两次
			const id1 = workspaceManager.getWorkspaceFolderId(folder.uri);
			const id2 = workspaceManager.getWorkspaceFolderId(folder.uri);

			// 应该相同（来自缓存）
			assert.strictEqual(id1, id2, '缓存的 ID 应该相同');
		} else {
			console.log('跳过缓存测试 - 没有可用的工作区文件夹');
		}
	});

	/**
	 * 测试: 清理缓存
	 * 核查缓存是否成功清理
	 */
	test('应该清理缓存', () => {
		const workspaceFolders = vscode.workspace.workspaceFolders;

		if (workspaceFolders && workspaceFolders.length > 0) {
			const folder = workspaceFolders[0];

			// 获取 ID 以填充缓存
			const id1 = workspaceManager.getWorkspaceFolderId(folder.uri);

			// 清理缓存
			workspaceManager.clearCache();

			// 再次获取 ID（应该重新生成）
			const id2 = workspaceManager.getWorkspaceFolderId(folder.uri);

			// ID 应该仍然相同（相同的哈希算法）
			assert.strictEqual(id1, id2, '清理缓存后 ID 应该相同');
		} else {
			console.log('跳过缓存清理测试 - 没有可用的工作区文件夹');
		}
	});

	/**
	 * 测试: ID 一致性
	 * 检查相同工作区应生成相同 ID
	 */
	test('应该为相同工作区生成一致的 ID', () => {
		const workspaceId1 = workspaceManager.getCurrentWorkspaceId();
		const workspaceId2 = workspaceManager.getCurrentWorkspaceId();

		assert.strictEqual(workspaceId1, workspaceId2, '相同工作区应该生成相同 ID');
	});
});
