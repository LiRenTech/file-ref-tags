import * as vscode from 'vscode';
import * as crypto from 'crypto';
import { ErrorHandler } from '../utils/ErrorHandler';

/**
 * WorkspaceManager 负责工作区标识和状态管理
 * 支持单根、多根和无工作区三种模式
 */
export class WorkspaceManager {
	private currentWorkspaceId: string | null = null;
	private workspaceIdCache: Map<string, string> = new Map();
	private changeEmitter: vscode.EventEmitter<string | null> = new vscode.EventEmitter<string | null>();

	constructor() {
		try {
			// 初始化当前工作区ID
			this.currentWorkspaceId = this.getCurrentWorkspaceId();
			ErrorHandler.logInfo('WorkspaceManager initialized', { workspaceId: this.currentWorkspaceId });

			// 监听工作区文件夹变化事件
			vscode.workspace.onDidChangeWorkspaceFolders(() => {
				try {
					const newWorkspaceId = this.getCurrentWorkspaceId();
					if (newWorkspaceId !== this.currentWorkspaceId) {
						ErrorHandler.logInfo('Workspace changed', {
							from: this.currentWorkspaceId,
							to: newWorkspaceId
						});
						this.currentWorkspaceId = newWorkspaceId;
						this.changeEmitter.fire(newWorkspaceId);
					}
				} catch (error) {
					ErrorHandler.handleError('Failed to handle workspace change', error, {
						showUser: true
					});
				}
			});
		} catch (error) {
			ErrorHandler.handleError('Failed to initialize WorkspaceManager', error, {
				showUser: true
			});
			// 设置为 null 以便后续操作可以继续
			this.currentWorkspaceId = null;
		}
	}

	/**
	 * 获取当前工作区的唯一标识符
	 * - 对于单根工作区，使用工作区路径的哈希值
	 * - 对于多根工作区，使用工作区文件路径的哈希值
	 * - 对于无工作区模式，返回 null
	 */
	getCurrentWorkspaceId(): string | null {
		try {
			const workspaceFolders = vscode.workspace.workspaceFolders;

			// 无工作区模式
			if (!workspaceFolders || workspaceFolders.length === 0) {
				return null;
			}

			// 单根工作区
			if (workspaceFolders.length === 1) {
				const folderPath = workspaceFolders[0].uri.fsPath;
				return this.getOrCreateWorkspaceId(folderPath);
			}

			// 多根工作区 - 使用工作区文件路径
			const workspaceFile = vscode.workspace.workspaceFile;
			if (workspaceFile) {
				const workspaceFilePath = workspaceFile.fsPath;
				return this.getOrCreateWorkspaceId(workspaceFilePath);
			}

			// 如果没有工作区文件，使用所有文件夹路径的组合哈希
			const combinedPath = workspaceFolders
				.map(folder => folder.uri.fsPath)
				.sort()
				.join('|');
			return this.getOrCreateWorkspaceId(combinedPath);
		} catch (error) {
			ErrorHandler.handleError('Failed to get workspace ID', error, {
				showUser: false
			});
			return null;
		}
	}

	/**
	 * 获取指定工作区文件夹的标识符
	 * 用于多根工作区场景
	 */
	getWorkspaceFolderId(folderUri: vscode.Uri): string {
		try {
			const folderPath = folderUri.fsPath;
			return this.getOrCreateWorkspaceId(folderPath);
		} catch (error) {
			ErrorHandler.handleError('Failed to get workspace folder ID', error, {
				showUser: false,
				context: { folderUri: folderUri.toString() }
			});
			// 返回一个默认值以避免中断操作
			return 'unknown';
		}
	}

	/**
	 * 监听工作区变化事件
	 */
	onWorkspaceChanged(callback: (workspaceId: string | null) => void): vscode.Disposable {
		return this.changeEmitter.event(callback);
	}

	/**
	 * 获取所有工作区文件夹的标识符
	 * 返回 Map<工作区路径, 工作区ID>
	 */
	getAllWorkspaceFolderIds(): Map<string, string> {
		const result = new Map<string, string>();
		const workspaceFolders = vscode.workspace.workspaceFolders;

		if (workspaceFolders) {
			for (const folder of workspaceFolders) {
				const folderPath = folder.uri.fsPath;
				const folderId = this.getWorkspaceFolderId(folder.uri);
				result.set(folderPath, folderId);
			}
		}

		return result;
	}

	/**
	 * 获取或创建工作区标识符（使用缓存）
	 * 使用 SHA-256 哈希算法生成标识符
	 */
	private getOrCreateWorkspaceId(path: string): string {
		// 检查缓存
		if (this.workspaceIdCache.has(path)) {
			return this.workspaceIdCache.get(path)!;
		}

		// 生成哈希值
		const hash = crypto.createHash('sha256');
		hash.update(path);
		const workspaceId = hash.digest('hex').substring(0, 16); // 使用前16个字符

		// 缓存结果
		this.workspaceIdCache.set(path, workspaceId);

		return workspaceId;
	}

	/**
	 * 清理缓存（用于测试或内存管理）
	 */
	clearCache(): void {
		this.workspaceIdCache.clear();
	}

	/**
	 * 释放资源
	 */
	dispose(): void {
		this.changeEmitter.dispose();
		this.clearCache();
	}
}
