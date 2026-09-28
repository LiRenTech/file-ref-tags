// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { TEMPLATE } from './view/template';
import { ReferenceItem, ReferenceGroup } from './types/referenct';
import { WorkspaceManager } from './workspace/WorkspaceManager';
import { StorageManager } from './storage/StorageManager';
import { MigrationManager } from './migration/MigrationManager';
import { ErrorHandler } from './utils/ErrorHandler';
import { LRUCache } from './utils/LRUCache';

// Module-level variable to store dataManager for cleanup
let globalDataManager: ReferenceDataManager | null = null;

// 数据管理类
class ReferenceDataManager {
	private cache: LRUCache; // LRU 缓存
	private currentWorkspaceId: string | null;
	private storageManager: StorageManager;
	private workspaceManager: WorkspaceManager;
	private saveDebounceTimer: NodeJS.Timeout | null = null;
	private readonly SAVE_DEBOUNCE_DELAY = 500; // 500ms 防抖延迟
	private pendingSaves: Set<string> = new Set(); // 待保存的工作区ID

	constructor(
		context: vscode.ExtensionContext,
		workspaceManager: WorkspaceManager
	) {
		this.workspaceManager = workspaceManager;
		this.storageManager = new StorageManager(context);
		this.cache = new LRUCache(5); // 最多缓存 5 个工作区
		this.currentWorkspaceId = this.workspaceManager.getCurrentWorkspaceId();

		// 延迟加载：不在构造函数中加载数据，只在需要时加载
		// 数据将在第一次访问时（getReferences/getGroups）或工作区切换时加载

		// 监听工作区变化
		this.workspaceManager.onWorkspaceChanged(async (workspaceId) => {
			await this.switchWorkspace(workspaceId);
		});
	}

	/**
	 * 确保当前工作区的数据已加载
	 * 实现延迟加载策略
	 */
	private async ensureCurrentWorkspaceLoaded(): Promise<void> {
		const key = this.getWorkspaceKey(this.currentWorkspaceId);
		if (!this.cache.has(key)) {
			await this.loadCurrentWorkspaceData();
		}
	}

	/**
	 * 加载当前工作区的数据
	 */
	private async loadCurrentWorkspaceData(): Promise<void> {
		try {
			const data = await this.storageManager.loadWorkspaceData(this.currentWorkspaceId);
			const key = this.getWorkspaceKey(this.currentWorkspaceId);
			this.cache.set(key, data.references, data.groups);
			ErrorHandler.logInfo('Current workspace data loaded', {
				workspaceId: this.currentWorkspaceId,
				referencesCount: data.references.length,
				groupsCount: data.groups.length
			});
		} catch (error) {
			ErrorHandler.handleError('Failed to load current workspace data', error, {
				showUser: false,
				context: { workspaceId: this.currentWorkspaceId }
			});
			// 加载失败时返回空列表
			const key = this.getWorkspaceKey(this.currentWorkspaceId);
			this.cache.set(key, [], []);
		}
	}

	/**
	 * 切换到指定工作区的数据上下文
	 */
	async switchWorkspace(workspaceId: string | null): Promise<void> {
		try {
			ErrorHandler.logInfo('Switching workspace', {
				from: this.currentWorkspaceId,
				to: workspaceId
			});

			// 立即保存所有待保存的数据
			await this.flushPendingSaves();

			// 保存当前工作区的数据
			if (this.currentWorkspaceId !== null || workspaceId !== null) {
				await this.saveCurrentWorkspaceData();
			}

			// 更新当前工作区ID
			this.currentWorkspaceId = workspaceId;

			// 加载新工作区的数据（如果尚未加载）
			const key = this.getWorkspaceKey(workspaceId);
			if (!this.cache.has(key)) {
				try {
					const data = await this.storageManager.loadWorkspaceData(workspaceId);
					this.cache.set(key, data.references, data.groups);
				} catch (error) {
					ErrorHandler.handleError('Failed to load workspace data', error, {
						showUser: false,
						context: { workspaceId }
					});
					// 加载失败时返回空列表
					this.cache.set(key, [], []);
				}
			}
		} catch (error) {
			ErrorHandler.handleError('Failed to switch workspace', error, {
				showUser: true,
				context: { workspaceId }
			});
		}
	}

	/**
	 * 保存当前工作区的数据
	 */
	private async saveCurrentWorkspaceData(): Promise<void> {
		try {
			const key = this.getWorkspaceKey(this.currentWorkspaceId);
			const cacheData = this.cache.get(key);
			const references = cacheData?.references || [];
			const groups = cacheData?.groups || [];

			await this.storageManager.saveWorkspaceData(this.currentWorkspaceId, {
				references,
				groups
			});
		} catch (error) {
			ErrorHandler.handleError('Failed to save current workspace data', error, {
				showUser: true,
				context: { workspaceId: this.currentWorkspaceId }
			});
			// 保存失败不应阻止其他操作，只记录错误
		}
	}

	/**
	 * 使用防抖机制保存当前工作区的数据
	 * 合并短时间内的多次写入操作，减少磁盘 I/O
	 */
	private debouncedSaveCurrentWorkspaceData(): void {
		// 将当前工作区添加到待保存集合（包括全局工作区）
		this.pendingSaves.add(this.getWorkspaceKey(this.currentWorkspaceId));

		// 清除之前的定时器
		if (this.saveDebounceTimer) {
			clearTimeout(this.saveDebounceTimer);
		}

		// 设置新的定时器
		this.saveDebounceTimer = setTimeout(async () => {
			// 保存所有待保存的工作区
			const workspacesToSave = Array.from(this.pendingSaves);
			this.pendingSaves.clear();

			for (const workspaceKey of workspacesToSave) {
				try {
					const cacheData = this.cache.get(workspaceKey);
					if (cacheData) {
						const workspaceId = workspaceKey === '__global__' ? null : workspaceKey;
						await this.storageManager.saveWorkspaceData(workspaceId, {
							references: cacheData.references,
							groups: cacheData.groups
						});
					}
				} catch (error) {
					ErrorHandler.handleError('Failed to save workspace data (debounced)', error, {
						showUser: false,
						context: { workspaceKey }
					});
				}
			}

			this.saveDebounceTimer = null;
		}, this.SAVE_DEBOUNCE_DELAY);
	}

	/**
	 * 立即保存所有待保存的数据（用于工作区切换或扩展停用）
	 */
	private async flushPendingSaves(): Promise<void> {
		// 清除防抖定时器
		if (this.saveDebounceTimer) {
			clearTimeout(this.saveDebounceTimer);
			this.saveDebounceTimer = null;
		}

		// 保存所有待保存的工作区
		const workspacesToSave = Array.from(this.pendingSaves);
		this.pendingSaves.clear();

		for (const workspaceKey of workspacesToSave) {
			try {
				const cacheData = this.cache.get(workspaceKey);
				if (cacheData) {
					const workspaceId = workspaceKey === '__global__' ? null : workspaceKey;
					await this.storageManager.saveWorkspaceData(workspaceId, {
						references: cacheData.references,
						groups: cacheData.groups
					});
				}
			} catch (error) {
				ErrorHandler.handleError('Failed to flush pending saves', error, {
					showUser: false,
					context: { workspaceKey }
				});
			}
		}
	}

	/**
	 * 获取工作区的键（用于 Map）
	 */
	private getWorkspaceKey(workspaceId: string | null): string {
		return workspaceId || '__global__';
	}

	/**
	 * 获取当前工作区的引用列表
	 */
	private getCurrentReferences(): ReferenceItem[] {
		const key = this.getWorkspaceKey(this.currentWorkspaceId);
		const cacheData = this.cache.get(key);
		return cacheData?.references || [];
	}

	/**
	 * 获取当前工作区的分组列表
	 */
	private getCurrentGroups(): ReferenceGroup[] {
		const key = this.getWorkspaceKey(this.currentWorkspaceId);
		const cacheData = this.cache.get(key);
		return cacheData?.groups || [];
	}

	/**
	 * 设置当前工作区的引用列表
	 */
	private setCurrentReferences(refs: ReferenceItem[]): void {
		const key = this.getWorkspaceKey(this.currentWorkspaceId);
		const cacheData = this.cache.get(key);
		const groups = cacheData?.groups || [];
		this.cache.set(key, refs, groups);
	}

	/**
	 * 设置当前工作区的分组列表
	 */
	private setCurrentGroups(grps: ReferenceGroup[]): void {
		const key = this.getWorkspaceKey(this.currentWorkspaceId);
		const cacheData = this.cache.get(key);
		const references = cacheData?.references || [];
		this.cache.set(key, references, grps);
	}

	// 添加引用项
	async addReference(
		reference: Omit<ReferenceItem, 'id' | 'createdAt' | 'updatedAt'>,
		workspaceId?: string
	): Promise<ReferenceItem> {
		// 如果指定了工作区ID，确保该工作区已加载
		const targetWorkspaceId = workspaceId !== undefined ? workspaceId : this.currentWorkspaceId;
		if (targetWorkspaceId === this.currentWorkspaceId) {
			await this.ensureCurrentWorkspaceLoaded();
		}

		const now = new Date().toISOString();
		const newReference: ReferenceItem = {
			...reference,
			id: `ref-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
			createdAt: now,
			updatedAt: now
		};

		// 在多根工作区场景下，为引用添加 workspaceId 标识
		if (this.isMultiRootWorkspace() && targetWorkspaceId) {
			newReference.workspaceId = targetWorkspaceId;
		}
		
		const key = this.getWorkspaceKey(targetWorkspaceId);
		const cacheData = this.cache.get(key);
		const refs = cacheData?.references || [];
		const groups = cacheData?.groups || [];
		refs.push(newReference);
		this.cache.set(key, refs, groups);

		// 只有在操作当前工作区时才保存
		if (targetWorkspaceId === this.currentWorkspaceId) {
			this.debouncedSaveCurrentWorkspaceData();
		}

		return newReference;
	}

	// 添加标签组
	async addGroup(name: string, workspaceId?: string): Promise<ReferenceGroup> {
		// 如果指定了工作区ID，确保该工作区已加载
		const targetWorkspaceId = workspaceId !== undefined ? workspaceId : this.currentWorkspaceId;
		if (targetWorkspaceId === this.currentWorkspaceId) {
			await this.ensureCurrentWorkspaceLoaded();
		}

		const now = new Date().toISOString();
		const newGroup: ReferenceGroup = {
			id: `group-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
			name: name,
			createdAt: now,
			updatedAt: now
		};

		// 如果指定了工作区ID，添加到该工作区；否则添加到当前工作区
		const key = this.getWorkspaceKey(targetWorkspaceId);
		const cacheData = this.cache.get(key);
		const refs = cacheData?.references || [];
		const grps = cacheData?.groups || [];
		grps.push(newGroup);
		this.cache.set(key, refs, grps);

		// 只有在操作当前工作区时才保存
		if (targetWorkspaceId === this.currentWorkspaceId) {
			this.debouncedSaveCurrentWorkspaceData();
		}

		return newGroup;
	}

	// 获取所有引用项
	async getReferences(): Promise<ReferenceItem[]> {
		await this.ensureCurrentWorkspaceLoaded();
		return [...this.getCurrentReferences()];
	}

	// 获取所有标签组
	async getGroups(): Promise<ReferenceGroup[]> {
		await this.ensureCurrentWorkspaceLoaded();
		return [...this.getCurrentGroups()];
	}

	// 更新引用项顺序
	async updateOrder(newOrder: string[]): Promise<void> {
		await this.ensureCurrentWorkspaceLoaded();
		const currentRefs = this.getCurrentReferences();
		const newReferences: ReferenceItem[] = [];
		newOrder.forEach(id => {
			const ref = currentRefs.find(r => r.id === id);
			if (ref) {
				newReferences.push(ref);
			}
		});
		// 添加未在新顺序中的引用项
		currentRefs.forEach(ref => {
			if (!newOrder.includes(ref.id)) {
				newReferences.push(ref);
			}
		});
		this.setCurrentReferences(newReferences);
		this.debouncedSaveCurrentWorkspaceData();
	}

	// 更新分组顺序
	async updateGroupOrder(newOrder: string[]): Promise<void> {
		await this.ensureCurrentWorkspaceLoaded();
		const currentGrps = this.getCurrentGroups();
		const newGroups: ReferenceGroup[] = [];
		newOrder.forEach(id => {
			const group = currentGrps.find(g => g.id === id);
			if (group) {
				newGroups.push(group);
			}
		});
		// 添加未在新顺序中的分组
		currentGrps.forEach(group => {
			if (!newOrder.includes(group.id)) {
				newGroups.push(group);
			}
		});
		this.setCurrentGroups(newGroups);
		this.debouncedSaveCurrentWorkspaceData();
	}

	// 删除引用项
	async deleteReference(id: string): Promise<void> {
		await this.ensureCurrentWorkspaceLoaded();
		const currentRefs = this.getCurrentReferences();
		this.setCurrentReferences(currentRefs.filter(r => r.id !== id));
		this.debouncedSaveCurrentWorkspaceData();
	}

	// 删除标签组
	async deleteGroup(id: string): Promise<void> {
		await this.ensureCurrentWorkspaceLoaded();
		const currentRefs = this.getCurrentReferences();
		const currentGrps = this.getCurrentGroups();

		// 移除引用项中对已删除组的引用，将它们改为无分组
		const updatedRefs = currentRefs.map(ref => {
			if (ref.groupId === id) {
				const updatedRef = { ...ref };
				delete updatedRef.groupId;
				return updatedRef;
			}
			return ref;
		});
		this.setCurrentReferences(updatedRefs);

		// 删除组
		this.setCurrentGroups(currentGrps.filter(g => g.id !== id));
		this.debouncedSaveCurrentWorkspaceData();
	}

	// 更新引用项标题
	async updateReferenceTitle(id: string, title: string): Promise<void> {
		await this.ensureCurrentWorkspaceLoaded();
		const currentRefs = this.getCurrentReferences();
		const reference = currentRefs.find(r => r.id === id);
		if (reference) {
			reference.title = title;
			reference.updatedAt = new Date().toISOString();
			this.setCurrentReferences(currentRefs);
			this.debouncedSaveCurrentWorkspaceData();
		}
	}
	
	// 更新引用项目标文件路径
	async updateReferenceTargetFilePath(id: string, targetFilePath: string): Promise<void> {
		await this.ensureCurrentWorkspaceLoaded();
		const currentRefs = this.getCurrentReferences();
		const reference = currentRefs.find(r => r.id === id);
		if (reference) {
			reference.targetFilePath = targetFilePath;
			reference.updatedAt = new Date().toISOString();
			this.setCurrentReferences(currentRefs);
			this.debouncedSaveCurrentWorkspaceData();
		}
	}

	// 更新引用项的标签组
	async updateReferenceGroup(id: string, groupId: string | null): Promise<void> {
		await this.ensureCurrentWorkspaceLoaded();
		const currentRefs = this.getCurrentReferences();
		const reference = currentRefs.find(r => r.id === id);
		if (reference) {
			if (groupId) {
				reference.groupId = groupId;
			} else {
				delete reference.groupId;
			}
			reference.updatedAt = new Date().toISOString();
			this.setCurrentReferences(currentRefs);
			this.debouncedSaveCurrentWorkspaceData();
		}
	}

	/**
	 * 清理指定工作区的缓存数据
	 */
	clearCache(workspaceId: string): void {
		const key = this.getWorkspaceKey(workspaceId);
		this.cache.delete(key);
	}

	/**
	 * 检查是否为多根工作区
	 */
	private isMultiRootWorkspace(): boolean {
		const workspaceFolders = vscode.workspace.workspaceFolders;
		return workspaceFolders !== undefined && workspaceFolders.length > 1;
	}

	/**
	 * 获取所有工作区文件夹的引用数据
	 * 用于多根工作区场景
	 */
	getAllWorkspaceFolderReferences(): Map<string, ReferenceItem[]> {
		const result = new Map<string, ReferenceItem[]>();
		const folderIds = this.workspaceManager.getAllWorkspaceFolderIds();
		
		for (const [folderPath, folderId] of folderIds) {
			const key = this.getWorkspaceKey(folderId);
			const cacheData = this.cache.get(key);
			const refs = cacheData?.references || [];
			result.set(folderId, refs);
		}
		
		return result;
	}

	/**
	 * 为指定的工作区文件夹添加引用
	 * 用于多根工作区场景
	 */
	addReferenceToFolder(
		folderUri: vscode.Uri,
		reference: Omit<ReferenceItem, 'id' | 'createdAt' | 'updatedAt'>
	): Promise<ReferenceItem> {
		const folderId = this.workspaceManager.getWorkspaceFolderId(folderUri);
		return this.addReference(reference, folderId);
	}

	/**
	 * 释放资源并保存所有待保存的数据
	 */
	async dispose(): Promise<void> {
		await this.flushPendingSaves();
	}

	// 获取存储路径（用于向后兼容）
	getStoragePath(): string {
		if (this.currentWorkspaceId) {
			return this.storageManager.getWorkspaceStoragePath(this.currentWorkspaceId);
		} else {
			return this.storageManager.getGlobalStoragePath();
		}
	}
}

// Webview视图提供器
class FileRefTagsViewProvider implements vscode.WebviewViewProvider {
	private _webviewView?: vscode.WebviewView;
	private _dataManager: ReferenceDataManager;
	private _workspaceManager: WorkspaceManager;

	constructor(
		private readonly _extensionUri: vscode.Uri,
		dataManager: ReferenceDataManager,
		workspaceManager: WorkspaceManager
	) {
		this._dataManager = dataManager;
		this._workspaceManager = workspaceManager;

		// 监听工作区变化，自动更新视图
		this._workspaceManager.onWorkspaceChanged(() => {
			this.notifyUpdate();
		});
	}

	resolveWebviewView(
		webviewView: vscode.WebviewView,
		context: vscode.WebviewViewResolveContext,
		_token: vscode.CancellationToken
	) {
		this._webviewView = webviewView;

		// Set the webview options
		webviewView.webview.options = {
			// Allow scripts in the webview
			enableScripts: true,
			localResourceRoots: [this._extensionUri]
		};

		// Set the webview HTML content
		webviewView.webview.html = this._getHtmlForWebview(webviewView.webview);

		// Handle messages from the webview
		webviewView.webview.onDidReceiveMessage(
			async message => {
				switch (message.command) {
					case 'getReferences':
						await this._sendReferences();
						return;
					case 'updateOrder':
						await this._dataManager.updateOrder(message.order);
						await this._sendReferences();
						return;
					case 'updateGroupOrder':
						await this._dataManager.updateGroupOrder(message.order);
						await this._sendReferences();
						return;
					case 'deleteReference':
						await this._dataManager.deleteReference(message.id);
						await this._sendReferences();
						return;
					case 'jumpToReference':
						await this._jumpToReference(message.id);
						return;
					case 'showStorageLocation':
						await this._showStorageLocation();
						return;
					case 'updateReferenceTitle':
						await this._dataManager.updateReferenceTitle(message.id, message.title);
						await this._sendReferences();
						return;
					case 'addGroup':
						await this._addGroup(message.name);
						return;
					case 'deleteGroup':
						await this._dataManager.deleteGroup(message.id);
						await this._sendReferences();
						return;
					case 'updateReferenceGroup':
						await this._dataManager.updateReferenceGroup(message.id, message.groupId);
						await this._sendReferences();
						return;
				}
			},
			undefined,
			// No need for a disposal token here since webviewView is already tracked
		);

		// Handle view state changes
		webviewView.onDidChangeVisibility(() => {
			if (webviewView.visible) {
				// Update the view when it becomes visible
				this._sendReferences();
			}
		});

		// 监听主题变化
		// 注意：VS Code的CSS变量会自动更新，但为了确保兼容性，我们在主题变化时重新设置HTML
		const themeChangeDisposable = vscode.window.onDidChangeActiveColorTheme(() => {
			if (this._webviewView?.visible) {
				// 重新设置HTML内容以应用新的主题变量
				// CSS变量会自动更新，但重新设置HTML可以确保所有样式都正确应用
				this._webviewView.webview.html = this._getHtmlForWebview(this._webviewView.webview);
				// 重新发送引用数据以恢复状态
				setTimeout(() => {
					this._sendReferences();
				}, 50);
			}
		});

		// 将主题变化监听器添加到webview的dispose中
		webviewView.onDidDispose(() => {
			themeChangeDisposable.dispose();
		});
	}

	// 发送引用数据到webview
	private async _sendReferences(): Promise<void> {
		if (this._webviewView) {
			const workspaceFolders = vscode.workspace.workspaceFolders;
			const isMultiRoot = workspaceFolders !== undefined && workspaceFolders.length > 1;
			
			// 获取工作区信息
			const workspaceInfo = {
				isMultiRoot,
				currentWorkspaceId: this._workspaceManager.getCurrentWorkspaceId(),
				workspaceFolders: isMultiRoot ? this._workspaceManager.getAllWorkspaceFolderIds() : undefined
			};

			this._webviewView.webview.postMessage({
				command: 'updateReferences',
				references: await this._dataManager.getReferences(),
				groups: await this._dataManager.getGroups(),
				workspaceInfo: workspaceInfo
			});
		}
	}

	// 添加标签组
	private async _addGroup(name: string): Promise<void> {
		await this._dataManager.addGroup(name);
		await this._sendReferences();
	}

	// 跳转到引用位置
	private async _jumpToReference(id: string): Promise<void> {
		const references = await this._dataManager.getReferences();
		const reference = references.find(r => r.id === id);
		if (!reference) {
			return;
		}

		try {
			switch (reference.type) {
				case 'file':
					// 直接跳转到文件
					if (reference.filePath) {
						const uri = vscode.Uri.file(reference.filePath);
						await vscode.window.showTextDocument(uri);
					}
					break;
				case 'file-snippet':
					// 跳转到文件并搜索代码片段
					if (reference.filePath && reference.snippet) {
						const uri = vscode.Uri.file(reference.filePath);
						const textEditor = await vscode.window.showTextDocument(uri);
						const doc = textEditor.document;
						// 搜索代码片段
						const text = doc.getText();
						const index = text.indexOf(reference.snippet);
						if (index !== -1) {
							const startPosition = doc.positionAt(index);
							const endPosition = doc.positionAt(index + reference.snippet.length);
							const range = new vscode.Range(startPosition, endPosition);
							await vscode.window.showTextDocument(uri, { selection: range });
							// 确保选中的内容可见
							await textEditor.revealRange(range, vscode.TextEditorRevealType.InCenter);
						} else {
							vscode.window.showWarningMessage('代码片段已不存在于文件中');
						}
					}
					break;
				case 'global-snippet':
					// 全局搜索代码片段
					if (reference.snippet) {
						// 尝试使用层级搜索算法
						await this._jumpToGlobalSnippetWithHierarchy(reference);
					}
					break;
				case 'comment':
					// 注释项，无跳转功能
					break;
			}
		} catch (error) {
			console.error('Failed to jump to reference:', error);
			vscode.window.showErrorMessage('跳转到引用失败');
		}
	}

	// 通知webview更新引用数据
	async notifyUpdate(): Promise<void> {
		await this._sendReferences();
	}

	// 显示存储位置
	private async _showStorageLocation(): Promise<void> {
		try {
			if ('getStoragePath' in this._dataManager) {
				const storagePath = (this._dataManager as any).getStoragePath();
				const uri = vscode.Uri.file(storagePath);

				// 显示文件在资源管理器中
				await vscode.commands.executeCommand('revealFileInOS', uri);
				// 同时在编辑器中打开文件
				await vscode.window.showTextDocument(uri);
			} else {
				vscode.window.showErrorMessage('无法获取存储路径');
			}
		} catch (error) {
			console.error('显示存储位置失败:', error);
			vscode.window.showErrorMessage('显示存储位置失败，可能需要先有引用数据才行');
		}
	}

	// 生成webview HTML
	private _getHtmlForWebview(webview: vscode.Webview): string {
		return TEMPLATE;
	}

	// 使用层级搜索跳转到全局代码片段
	private async _jumpToGlobalSnippetWithHierarchy(reference: ReferenceItem): Promise<void> {
		if (!reference.snippet) {
			return;
		}

		const snippet = reference.snippet;
		
		// 首先尝试在记录的文件路径中查找
		if (reference.targetFilePath) {
			const foundFilePath = await this._searchAndJumpInFile(reference.targetFilePath, snippet);
			if (foundFilePath) {
				return;
			}
		}

		// 如果在记录的文件中没有找到，则使用层级搜索
		if (reference.targetFilePath) {
			const foundInHierarchy = await this._hierarchicalSearchAndJump(reference.targetFilePath, snippet, reference.id);
			if (foundInHierarchy) {
				return;
			}
		}

		// 如果层级搜索没有找到，则进行全局搜索
		await this._globalSearchAndJump(reference);
	}

	// 在指定文件中搜索代码片段并跳转
	private async _searchAndJumpInFile(filePath: string, snippet: string): Promise<string | null> {
		if (!snippet) {
			return null;
		}
		
		try {
			const uri = vscode.Uri.file(filePath);
			const doc = await vscode.workspace.openTextDocument(uri);
			const text = doc.getText();
			const index = text.indexOf(snippet);
			
			if (index !== -1) {
				const textEditor = await vscode.window.showTextDocument(uri);
				const startPosition = doc.positionAt(index);
				const endPosition = doc.positionAt(index + snippet.length);
				const range = new vscode.Range(startPosition, endPosition);
				
				await vscode.window.showTextDocument(uri, { selection: range });
				// 确保选中的内容可见
				await textEditor.revealRange(range, vscode.TextEditorRevealType.InCenter);
				
				return filePath;  // 返回找到的文件路径
			}
		} catch (error) {
			console.error('无法在文件中搜索代码片段:', filePath, error);
		}
		
		return null;
	}
	
	// 层级搜索并在找到后跳转
	private async _hierarchicalSearchAndJump(originalFilePath: string, snippet: string, referenceId: string): Promise<boolean> {
		// 首先在原始文件所在目录搜索
		const originalDir = path.dirname(originalFilePath);
		
		console.log(`在文件所在目录 ${originalDir} 中搜索代码片段: ${snippet}`);
		
		// 搜索当前目录下的所有文件
		const currentDirFiles = await vscode.workspace.findFiles(`${originalDir.replace(/\\/g, '/')}/**`, '**/node_modules/**');
		
		for (const file of currentDirFiles) {
			const foundFilePath = await this._searchAndJumpInFile(file.fsPath, snippet);
			if (foundFilePath) {
				// 更新记录的文件路径
				this._dataManager.updateReferenceTargetFilePath(referenceId, foundFilePath);
				return true;
			}
		}
		
		// 如果在当前目录没找到，向上递归搜索父级目录
		let parentDir = path.dirname(originalDir);
		const rootPath = path.parse(originalDir).root; // 获取盘符或根目录
		
		while (parentDir !== rootPath && parentDir !== '.') {
			console.log(`在父级目录 ${parentDir} 中搜索代码片段: ${snippet}`);
			
			// 搜索当前父目录下的所有文件
			const parentDirFiles = await vscode.workspace.findFiles(`${parentDir.replace(/\\/g, '/')}/**`, '**/node_modules/**');
			
			for (const file of parentDirFiles) {
				const foundFilePath = await this._searchAndJumpInFile(file.fsPath, snippet);
				if (foundFilePath) {
					// 更新记录的文件路径
					this._dataManager.updateReferenceTargetFilePath(referenceId, foundFilePath);
					return true;
				}
			}
			
			// 继续向上一级目录搜索
			const nextParentDir = path.dirname(parentDir);
			if (nextParentDir === parentDir) {
				// 已经到达根目录
				break;
			}
			parentDir = nextParentDir;
		}
		
		return false;
	}
	
	// 全局搜索并在找到后跳转
	private async _globalSearchAndJump(reference: ReferenceItem): Promise<void> {
		if (!reference.snippet) {
			return;
		}
		
		const snippet = reference.snippet;
		
		// 先获取当前工作区的所有文件
		const files = await vscode.workspace.findFiles('**/*', '**/node_modules/**', 10000);
		console.log('全局搜索文件数量:', files.length);

		let matchCount = 0;
		let matchFile: vscode.Uri | undefined;
		let matchStartPosition: vscode.Position | undefined;
		let matchEndPosition: vscode.Position | undefined;

		// 遍历文件，查找包含代码片段的文件
		for (const file of files) {
			try {
				const doc = await vscode.workspace.openTextDocument(file);
				const text = doc.getText();
				const index = text.indexOf(snippet);
				if (index !== -1) {
					matchCount++;
					matchFile = file;
					matchStartPosition = doc.positionAt(index);
					matchEndPosition = doc.positionAt(index + snippet.length);
					// 如果超过1个匹配，就可以提前结束
					if (matchCount > 1) {
						break;
					}
				}
			} catch (error) {
				// 忽略无法打开的文件
				console.error('无法打开文件:', file.fsPath, error);
				continue;
			}
		}

		console.log('匹配数量:', matchCount);

		if (matchCount === 1 && matchFile && matchStartPosition && matchEndPosition) {
			const textEditor = await vscode.window.showTextDocument(matchFile);
			const range = new vscode.Range(matchStartPosition, matchEndPosition);
			await vscode.window.showTextDocument(matchFile, { selection: range });
			// 确保选中的内容可见
			await textEditor.revealRange(range, vscode.TextEditorRevealType.InCenter);
			
			// 更新记录的文件路径
			if (reference.targetFilePath !== matchFile.fsPath) {
				this._dataManager.updateReferenceTargetFilePath(reference.id, matchFile.fsPath);
			}
		} else if (matchCount === 0) {
			vscode.window.showWarningMessage('未找到匹配的代码片段');
		} else {
			vscode.window.showWarningMessage('代码片段已不是全局唯一');
		}
	}
}

// This method is called when your extension is activated
// Your extension is activated the very first time the command is executed
export async function activate(context: vscode.ExtensionContext) {

	// 初始化错误处理器
	ErrorHandler.initialize();
	ErrorHandler.logInfo('Extension "file-ref-tags" is activating');

	// Use the console to output diagnostic information (console.log) and errors (console.error)
	// This line of code will only be executed once when your extension is activated
	console.log('Congratulations, your extension "file-ref-tags" is now active!');

	try {
		// 初始化工作区管理器
		const workspaceManager = new WorkspaceManager();

		// 初始化存储管理器
		const storageManager = new StorageManager(context);

		// 初始化迁移管理器
		const migrationManager = new MigrationManager(context, storageManager);

		// 检查并执行数据迁移（如果需要）
		if (migrationManager.needsMigration()) {
			ErrorHandler.logInfo('Detected legacy data, starting migration...');
			
			try {
				const currentWorkspaceId = workspaceManager.getCurrentWorkspaceId();
				const migrationResult = await migrationManager.migrate(currentWorkspaceId);
				
				if (migrationResult.success) {
					vscode.window.showInformationMessage(
						`数据迁移成功！已迁移 ${migrationResult.migratedCount} 个项目到当前工作区。`
					);
					ErrorHandler.logInfo('Migration completed successfully', migrationResult);
				} else {
					vscode.window.showWarningMessage(
						`数据迁移失败：${migrationResult.errors.join(', ')}`
					);
					ErrorHandler.logError('Migration failed', new Error(migrationResult.errors.join(', ')));
				}
			} catch (error) {
				ErrorHandler.handleError('Migration process error', error, {
					showUser: true,
					actions: [
						{
							title: '查看日志',
							action: () => ErrorHandler.showOutputChannel()
						}
					]
				});
			}
		}

		// 初始化数据管理器
		const dataManager = new ReferenceDataManager(context, workspaceManager);
		globalDataManager = dataManager; // Store for cleanup in deactivate

		// 创建视图提供器
		const webviewViewProvider = new FileRefTagsViewProvider(context.extensionUri, dataManager, workspaceManager);
		context.subscriptions.push(
			vscode.window.registerWebviewViewProvider('file-ref-tags.list-view', webviewViewProvider)
		);

		// 注册工作区变化事件监听器
		context.subscriptions.push(
			vscode.workspace.onDidChangeWorkspaceFolders(async (event) => {
				try {
					ErrorHandler.logInfo('Workspace folders changed', {
						added: event.added.length,
						removed: event.removed.length
					});

					// 获取新的工作区ID
					const newWorkspaceId = workspaceManager.getCurrentWorkspaceId();
					
					// 切换到新的工作区数据
					await dataManager.switchWorkspace(newWorkspaceId);
					
					// 通知视图更新
					webviewViewProvider.notifyUpdate();
					
					// 清理已移除工作区的缓存
					for (const removed of event.removed) {
						const removedId = workspaceManager.getWorkspaceFolderId(removed.uri);
						dataManager.clearCache(removedId);
						ErrorHandler.logInfo('Cleared cache for removed workspace', { workspaceId: removedId });
					}
				} catch (error) {
					ErrorHandler.handleError('Failed to handle workspace folders change', error, {
						showUser: true
					});
				}
			})
		);

	// 注册处理URI的逻辑
	const handleUri = async (uri: vscode.Uri) => {
		try {
			// 解析URL查询参数
			const query = new URLSearchParams(uri.query);
			const filePath = query.get('filePath');
			const snippet = query.get('snippet');

			// 确保至少有一个参数
			if (!filePath && !snippet) {
				vscode.window.showErrorMessage('URL缺少必要参数：filePath或snippet');
				return;
			}

			// 解码参数
			const decodedFilePath = filePath ?? undefined;
			const decodedSnippet = snippet ?? undefined;

			// 根据参数组合决定跳转模式
			if (decodedFilePath && decodedSnippet) {
				// 模式1：file-snippet，跳转到文件并搜索代码片段
				await jumpToFileAndSnippet(decodedFilePath, decodedSnippet);
			} else if (decodedFilePath) {
				// 模式2：file，直接跳转到文件
				await jumpToFile(decodedFilePath);
			} else if (decodedSnippet) {
				// 模式3：global-snippet，全局搜索代码片段
				await jumpToGlobalSnippet(decodedSnippet);
			}
		} catch (error) {
			console.error('Failed to handle URI:', error);
			vscode.window.showErrorMessage(`处理URL失败：${error instanceof Error ? error.message : String(error)}`);
		}
	};

	// 跳转到文件
	const jumpToFile = async (filePath: string) => {
		try {
			let fileUri: vscode.Uri;

			// 检查是否为绝对路径
			if (path.isAbsolute(filePath)) {
				fileUri = vscode.Uri.file(filePath);
			} else {
				// 相对路径或仅文件名，在工作区中查找
				const workspaceFolders = vscode.workspace.workspaceFolders;
				if (!workspaceFolders || workspaceFolders.length === 0) {
					vscode.window.showErrorMessage('未打开工作区，无法使用相对路径或仅文件名');
					return;
				}

				// 查找匹配的文件
				const matches: vscode.Uri[] = [];
				for (const folder of workspaceFolders) {
					// 直接匹配文件名
					const files = await vscode.workspace.findFiles(`**/${filePath.replace(/\\/g, '/').replace(/\$/g, '\\$')}`, '**/node_modules/**');
					matches.push(...files);
				}

				if (matches.length === 0) {
					vscode.window.showErrorMessage(`未找到文件：${filePath}`);
					return;
				} else if (matches.length > 1) {
					vscode.window.showWarningMessage(`找到多个匹配文件，将打开第一个：${filePath}`);
				}

				fileUri = matches[0];
			}

			await vscode.window.showTextDocument(fileUri);
		} catch (error) {
			console.error('Failed to jump to file:', error);
			vscode.window.showErrorMessage(`跳转到文件失败：${error instanceof Error ? error.message : String(error)}`);
		}
	};

	// 跳转到文件并搜索代码片段
	const jumpToFileAndSnippet = async (filePath: string, snippet: string) => {
		try {
			let fileUri: vscode.Uri;

			// 检查是否为绝对路径
			if (path.isAbsolute(filePath)) {
				fileUri = vscode.Uri.file(filePath);
			} else {
				// 相对路径或仅文件名，在工作区中查找
				const workspaceFolders = vscode.workspace.workspaceFolders;
				if (!workspaceFolders || workspaceFolders.length === 0) {
					vscode.window.showErrorMessage('未打开工作区，无法使用相对路径或仅文件名');
					return;
				}

				// 查找匹配的文件，并结合代码片段筛选
				const matches: vscode.Uri[] = [];
				for (const folder of workspaceFolders) {
					// 直接匹配文件名
					const files = await vscode.workspace.findFiles(`**/${filePath.replace(/\\/g, '/').replace(/\$/g, '\\$')}`, '**/node_modules/**');
					matches.push(...files);
				}

				if (matches.length === 0) {
					vscode.window.showErrorMessage(`未找到文件：${filePath}`);
					return;
				}

				// 如果有多个匹配文件，结合代码片段筛选
				let targetFileUri: vscode.Uri | undefined;
				if (matches.length === 1) {
					targetFileUri = matches[0];
				} else {
					vscode.window.showInformationMessage(`找到${matches.length}个匹配文件，正在结合代码片段筛选...`);

					// 遍历每个匹配文件，查找包含代码片段的文件
					for (const match of matches) {
						try {
							const doc = await vscode.workspace.openTextDocument(match);
							const text = doc.getText();
							if (text.includes(snippet)) {
								targetFileUri = match;
								break;
							}
						} catch (error) {
							console.error(`无法打开文件：${match.fsPath}`, error);
							continue;
						}
					}

					if (!targetFileUri) {
						vscode.window.showErrorMessage(`找到${matches.length}个匹配文件，但没有包含指定代码片段的文件：${filePath}`);
						return;
					}

					vscode.window.showInformationMessage(`已筛选出包含代码片段的文件：${path.basename(targetFileUri.fsPath)}`);
				}

				fileUri = targetFileUri!;
			}

			const textEditor = await vscode.window.showTextDocument(fileUri);
			const doc = textEditor.document;
			// 搜索代码片段
			const text = doc.getText();
			const index = text.indexOf(snippet);
			if (index !== -1) {
				const startPosition = doc.positionAt(index);
				const endPosition = doc.positionAt(index + snippet.length);
				const range = new vscode.Range(startPosition, endPosition);
				await vscode.window.showTextDocument(fileUri, { selection: range });
				// 确保选中的内容可见
				await textEditor.revealRange(range, vscode.TextEditorRevealType.InCenter);
			} else {
				vscode.window.showWarningMessage(`文件中未找到指定代码片段：${fileUri.fsPath}`);
			}
		} catch (error) {
			console.error('Failed to jump to file and snippet:', error);
			vscode.window.showErrorMessage(`跳转到文件并搜索代码片段失败：${error instanceof Error ? error.message : String(error)}`);
		}
	};

	// 全局搜索并跳转到代码片段
	const jumpToGlobalSnippet = async (snippet: string) => {
		if (!snippet) {
			vscode.window.showErrorMessage('代码片段不能为空');
			return;
		}
		
		try {
			// 先获取当前工作区的所有文件
			const files = await vscode.workspace.findFiles('**/*', '**/node_modules/**', 10000);
			console.log('搜索文件数量:', files.length);

			let matchCount = 0;
			let matchFile: vscode.Uri | undefined;
			let matchStartPosition: vscode.Position | undefined;
			let matchEndPosition: vscode.Position | undefined;

			// 遍历文件，查找包含代码片段的文件
			for (const file of files) {
				try {
					const doc = await vscode.workspace.openTextDocument(file);
					const text = doc.getText();
					const index = text.indexOf(snippet);
					if (index !== -1) {
						matchCount++;
						matchFile = file;
						matchStartPosition = doc.positionAt(index);
						matchEndPosition = doc.positionAt(index + snippet.length);
						// 如果超过1个匹配，就可以提前结束
						if (matchCount > 1) {
							break;
						}
					}
				} catch (error) {
					// 忽略无法打开的文件
					console.error('无法打开文件:', file.fsPath, error);
					continue;
				}
			}

			console.log('匹配数量:', matchCount);

			if (matchCount === 1 && matchFile && matchStartPosition && matchEndPosition) {
				const textEditor = await vscode.window.showTextDocument(matchFile);
				const range = new vscode.Range(matchStartPosition, matchEndPosition);
				await vscode.window.showTextDocument(matchFile, { selection: range });
				// 确保选中的内容可见
				await textEditor.revealRange(range, vscode.TextEditorRevealType.InCenter);
			} else if (matchCount === 0) {
				vscode.window.showWarningMessage('未找到匹配的代码片段');
			} else {
				vscode.window.showWarningMessage('代码片段已不是全局唯一');
			}
		} catch (error) {
			console.error('Global search failed:', error);
			vscode.window.showErrorMessage(`全局搜索失败：${error instanceof Error ? error.message : String(error)}`);
		}
	};

	// 监听URI激活事件
	context.subscriptions.push(vscode.window.registerUriHandler({
		handleUri: handleUri
	}));

	// The command has been defined in the package.json file
	// Now provide the implementation of the command with registerCommand
	// The commandId parameter must match the command field in package.json
	const disposable = vscode.commands.registerCommand('file-ref-tags.helloWorld', () => {
		// The code you place here will be executed every time your command is executed
		// Display a message box to the user
		vscode.window.showInformationMessage('Hello World from file-ref-tags!');
	});

	context.subscriptions.push(disposable);

	// 注册添加当前文件到面板的命令
	const addCurrentFileDisposable = vscode.commands.registerCommand('file-ref-tags.addCurrentFile', async () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
			vscode.window.showErrorMessage('没有打开的文件');
			return;
		}

		const document = editor.document;
		const filePath = document.uri.fsPath;
		const fileName = path.basename(filePath);

		// 创建引用项
		await dataManager.addReference({
			type: 'file',
			title: fileName,
			filePath: filePath
		});

		// 通知webview更新
		await webviewViewProvider.notifyUpdate();
		vscode.window.showInformationMessage('已添加当前文件到面板');
	});

	context.subscriptions.push(addCurrentFileDisposable);

	// 注册添加当前文件+选中片段到面板的命令
	const addFileAndSnippetDisposable = vscode.commands.registerCommand('file-ref-tags.addFileAndSnippet', async () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
			vscode.window.showErrorMessage('没有打开的文件');
			return;
		}

		const selection = editor.selection;
		if (selection.isEmpty) {
			vscode.window.showErrorMessage('请先选中代码片段');
			return;
		}

		const document = editor.document;
		const filePath = document.uri.fsPath;
		const snippet = document.getText(selection);

		// 截取代码片段作为标题（最多50个字符）
		const snippetPreview = snippet.substring(0, 50) + (snippet.length > 50 ? '...' : '');
		const fileName = path.basename(filePath);
		const title = `${fileName}: ${snippetPreview}`;

		// 创建引用项
		await dataManager.addReference({
			type: 'file-snippet',
			title: title,
			filePath: filePath,
			snippet: snippet
		});

		// 通知webview更新
		await webviewViewProvider.notifyUpdate();
		vscode.window.showInformationMessage('已添加当前文件+选中片段到面板');
	});

	context.subscriptions.push(addFileAndSnippetDisposable);

	// 注册添加当前选中的全局唯一片段到面板的命令
	const addGlobalUniqueSnippetDisposable = vscode.commands.registerCommand('file-ref-tags.addGlobalUniqueSnippet', async () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
			vscode.window.showErrorMessage('没有打开的文件');
			return;
		}

		const selection = editor.selection;
		if (selection.isEmpty) {
			vscode.window.showErrorMessage('请先选中代码片段');
			return;
		}

		const document = editor.document;
		const filePath = document.uri.fsPath;
		const snippet = editor.document.getText(selection);

		// 截取代码片段作为标题（最多50个字符）
		const title = snippet.substring(0, 50) + (snippet.length > 50 ? '...' : '');

		// 直接创建引用项，不进行全局搜索，但记录当前文件路径
		const newReference = await dataManager.addReference({
			type: 'global-snippet',
			title: title,
			snippet: snippet,
			targetFilePath: filePath  // 记录当前文件路径
		});

		// 通知webview更新
		await webviewViewProvider.notifyUpdate();
		vscode.window.showInformationMessage('已添加当前选中的全局唯一片段到面板');
	});

	context.subscriptions.push(addGlobalUniqueSnippetDisposable);

	// 注册添加用户注释到面板的命令
	const addCommentDisposable = vscode.commands.registerCommand('file-ref-tags.addComment', async () => {
		// 显示输入框，让用户输入注释
		const comment = await vscode.window.showInputBox({
			prompt: '请输入注释内容',
			placeHolder: '例如：重要的API函数',
			validateInput: (value) => {
				if (!value || value.trim().length === 0) {
					return '注释内容不能为空';
				}
				return null;
			}
		});

		if (comment) {
			// 创建引用项
			await dataManager.addReference({
				type: 'comment',
				title: comment.trim()
			});

			// 通知webview更新
			await webviewViewProvider.notifyUpdate();
			vscode.window.showInformationMessage('已添加用户注释到面板');
		}
	});

	context.subscriptions.push(addCommentDisposable);

	// 注册添加分组命令
	const addGroupDisposable = vscode.commands.registerCommand('file-ref-tags.addGroup', async () => {
		// 显示输入框，让用户输入分组名称
		const groupName = await vscode.window.showInputBox({
			prompt: '请输入分组名称',
			placeHolder: '例如：API相关',
			validateInput: (value) => {
				if (!value || value.trim().length === 0) {
					return '分组名称不能为空';
				}
				return null;
			}
		});

		if (groupName) {
			// 创建分组
			await dataManager.addGroup(groupName.trim());
			// 通知webview更新
			await webviewViewProvider.notifyUpdate();
			vscode.window.showInformationMessage('已添加新分组');
		}
	});

	context.subscriptions.push(addGroupDisposable);

	// 辅助函数：生成 vscode:// 链接
	const generateVscodeLink = (filePath?: string, snippet?: string): string => {
		const scheme = vscode.env.uriScheme || 'vscode';
		const baseUrl = `${scheme}://lirentech.file-ref-tags`;
		const params = new URLSearchParams();

		if (filePath) {
			params.append('filePath', filePath);
		}
		if (snippet) {
			params.append('snippet', snippet);
		}

		const queryString = params.toString();
		return queryString ? `${baseUrl}?${queryString}` : baseUrl;
	};

	// 辅助函数：获取相对于工作区的路径
	const getWorkspaceRelativePath = (filePath: string): string | undefined => {
		const workspaceFolders = vscode.workspace.workspaceFolders;
		if (!workspaceFolders || workspaceFolders.length === 0) {
			return undefined;
		}

		// 查找匹配的工作区文件夹
		for (const folder of workspaceFolders) {
			const folderPath = folder.uri.fsPath;
			if (filePath.startsWith(folderPath)) {
				// 获取相对于工作区的路径
				const relativePath = path.relative(folderPath, filePath);
				return relativePath;
			}
		}

		return undefined;
	};

	// 辅助函数：检查代码片段在当前文件中的唯一性
	const checkSnippetUniquenessInFile = (document: vscode.TextDocument, snippet: string): { isUnique: boolean; count: number } => {
		const text = document.getText();
		// 使用 indexOf 查找所有匹配的片段（不重叠）
		let count = 0;
		let index = 0;
		while (index !== -1) {
			index = text.indexOf(snippet, index);
			if (index !== -1) {
				count++;
				index += snippet.length; // 移动到下一个可能的位置（不重叠）
			}
		}
		return {
			isUnique: count === 1,
			count: count
		};
	};

	// 注册复制链接（仅代码片段）的命令
	const copyLinkSnippetOnlyDisposable = vscode.commands.registerCommand('file-ref-tags.copyLinkSnippetOnly', async () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
			vscode.window.showErrorMessage('没有打开的文件');
			return;
		}

		const selection = editor.selection;
		if (selection.isEmpty) {
			vscode.window.showErrorMessage('请先选中代码片段');
			return;
		}

		const document = editor.document;
		const snippet = document.getText(selection);
		
		// 检查代码片段在当前文件中的唯一性
		const uniqueness = checkSnippetUniquenessInFile(document, snippet);
		if (!uniqueness.isUnique) {
			vscode.window.showWarningMessage(`警告：当前文件中存在 ${uniqueness.count} 个相同的代码片段，链接可能无法准确定位`);
		}

		const link = generateVscodeLink(undefined, snippet);

		await vscode.env.clipboard.writeText(link);
		vscode.window.showInformationMessage('链接已复制到剪贴板');
	});

	context.subscriptions.push(copyLinkSnippetOnlyDisposable);

	// 注册复制链接（仅文件名）的命令
	const copyLinkFileNameOnlyDisposable = vscode.commands.registerCommand('file-ref-tags.copyLinkFileNameOnly', async () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
			vscode.window.showErrorMessage('没有打开的文件');
			return;
		}

		const document = editor.document;
		const filePath = document.uri.fsPath;
		const fileName = path.basename(filePath);
		const link = generateVscodeLink(fileName, undefined);

		await vscode.env.clipboard.writeText(link);
		vscode.window.showInformationMessage('链接已复制到剪贴板');
	});

	context.subscriptions.push(copyLinkFileNameOnlyDisposable);

	// 注册复制链接（文件名+代码片段）的命令
	const copyLinkFileNameAndSnippetDisposable = vscode.commands.registerCommand('file-ref-tags.copyLinkFileNameAndSnippet', async () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
			vscode.window.showErrorMessage('没有打开的文件');
			return;
		}

		const selection = editor.selection;
		if (selection.isEmpty) {
			vscode.window.showErrorMessage('请先选中代码片段');
			return;
		}

		const document = editor.document;
		const filePath = document.uri.fsPath;
		const fileName = path.basename(filePath);
		const snippet = document.getText(selection);

		// 检查代码片段在当前文件中的唯一性
		const uniqueness = checkSnippetUniquenessInFile(document, snippet);
		if (!uniqueness.isUnique) {
			vscode.window.showWarningMessage(`警告：当前文件中存在 ${uniqueness.count} 个相同的代码片段，链接可能无法准确定位`);
		}

		const link = generateVscodeLink(fileName, snippet);

		await vscode.env.clipboard.writeText(link);
		vscode.window.showInformationMessage('链接已复制到剪贴板');
	});

	context.subscriptions.push(copyLinkFileNameAndSnippetDisposable);

	// 注册复制链接（父级文件夹+文件名+代码片段）的命令
	const copyLinkParentDirAndSnippetDisposable = vscode.commands.registerCommand('file-ref-tags.copyLinkParentDirAndSnippet', async () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
			vscode.window.showErrorMessage('没有打开的文件');
			return;
		}

		const selection = editor.selection;
		if (selection.isEmpty) {
			vscode.window.showErrorMessage('请先选中代码片段');
			return;
		}

		const document = editor.document;
		const filePath = document.uri.fsPath;
		const dirName = path.basename(path.dirname(filePath));
		const fileName = path.basename(filePath);
		const parentDirAndFileName = `${dirName}/${fileName}`;
		const snippet = document.getText(selection);

		// 检查代码片段在当前文件中的唯一性
		const uniqueness = checkSnippetUniquenessInFile(document, snippet);
		if (!uniqueness.isUnique) {
			vscode.window.showWarningMessage(`警告：当前文件中存在 ${uniqueness.count} 个相同的代码片段，链接可能无法准确定位`);
		}

		const link = generateVscodeLink(parentDirAndFileName, snippet);

		await vscode.env.clipboard.writeText(link);
		vscode.window.showInformationMessage('链接已复制到剪贴板');
	});

	context.subscriptions.push(copyLinkParentDirAndSnippetDisposable);

	// 注册复制链接（项目级路径+代码片段）的命令
	const copyLinkWorkspacePathAndSnippetDisposable = vscode.commands.registerCommand('file-ref-tags.copyLinkWorkspacePathAndSnippet', async () => {
		const editor = vscode.window.activeTextEditor;
		if (!editor) {
			vscode.window.showErrorMessage('没有打开的文件');
			return;
		}

		const selection = editor.selection;
		if (selection.isEmpty) {
			vscode.window.showErrorMessage('请先选中代码片段');
			return;
		}

		const document = editor.document;
		const filePath = document.uri.fsPath;
		const workspaceRelativePath = getWorkspaceRelativePath(filePath);

		if (!workspaceRelativePath) {
			vscode.window.showErrorMessage('无法获取项目级路径，请确保文件在工作区内');
			return;
		}

		const snippet = document.getText(selection);

		// 检查代码片段在当前文件中的唯一性
		const uniqueness = checkSnippetUniquenessInFile(document, snippet);
		if (!uniqueness.isUnique) {
			vscode.window.showWarningMessage(`警告：当前文件中存在 ${uniqueness.count} 个相同的代码片段，链接可能无法准确定位`);
		}

		// 将路径分隔符统一为正斜杠（URL友好）
		const normalizedPath = workspaceRelativePath.replace(/\\/g, '/');
		const link = generateVscodeLink(normalizedPath, snippet);

		await vscode.env.clipboard.writeText(link);
		vscode.window.showInformationMessage('链接已复制到剪贴板');
	});

	context.subscriptions.push(copyLinkWorkspacePathAndSnippetDisposable);

	// 注册显示日志命令
	const showLogsDisposable = vscode.commands.registerCommand('file-ref-tags.showLogs', () => {
		ErrorHandler.showOutputChannel();
	});

	context.subscriptions.push(showLogsDisposable);

		ErrorHandler.logInfo('Extension "file-ref-tags" activated successfully');
		
		// Return context for testing purposes
		return { context };
	} catch (error) {
		ErrorHandler.handleError('Failed to activate extension', error, {
			showUser: true,
			actions: [
				{
					title: '查看日志',
					action: () => ErrorHandler.showOutputChannel()
				}
			]
		});
		throw error; // Re-throw to let VSCode know activation failed
	}
}

// This method is called when your extension is deactivated
export async function deactivate() {
	ErrorHandler.logInfo('Extension "file-ref-tags" is deactivating');
	
	// Flush any pending saves before deactivation
	if (globalDataManager) {
		await globalDataManager.dispose();
		globalDataManager = null;
	}
	
	ErrorHandler.dispose();
}

// Export for testing
export { ReferenceDataManager };
