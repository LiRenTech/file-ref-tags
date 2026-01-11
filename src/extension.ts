// The module 'vscode' contains the VS Code extensibility API
// Import the module and reference it with the alias vscode in your code below
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { TEMPLATE } from './view/template';
import { ReferenceItem, ReferenceGroup } from './types/referenct';

// 数据管理类
class ReferenceDataManager {
	private references: ReferenceItem[] = [];
	private groups: ReferenceGroup[] = []; // 新增：标签组数组
	private storagePath: string;

	constructor(context: vscode.ExtensionContext) {
		// 获取存储路径
		if (context.storageUri) {
			this.storagePath = path.join(context.storageUri?.fsPath, 'references.json');
		} else { 
			this.storagePath = path.join(context.globalStorageUri.fsPath, 'references.json');
		}
		// 确保存储目录存在
		fs.mkdirSync(path.dirname(this.storagePath), { recursive: true });
		// 加载数据
		this.loadReferences();
	}

	// 加载引用数据
	private loadReferences(): void {
		try {
			if (fs.existsSync(this.storagePath)) {
				const data = fs.readFileSync(this.storagePath, 'utf8');
				const parsedData = JSON.parse(data);
				
				// 如果解析的数据包含groups字段，则同时加载引用和分组
				if (Array.isArray(parsedData.references) && Array.isArray(parsedData.groups)) {
					this.references = parsedData.references;
					this.groups = parsedData.groups;
				} else {
					// 向后兼容：如果数据格式是旧的数组格式
					this.references = Array.isArray(parsedData) ? parsedData : [];
					this.groups = [];
				}
			}
		} catch (error) {
			console.error('Failed to load references:', error);
			this.references = [];
			this.groups = [];
		}
	}

	// 保存引用数据
	private saveReferences(): void {
		try {
			// 保存引用和分组数据
			const dataToSave = {
				references: this.references,
				groups: this.groups
			};
			fs.writeFileSync(this.storagePath, JSON.stringify(dataToSave, null, 2), 'utf8');
		} catch (error) {
			console.error('Failed to save references:', error);
		}
	}

	// 添加引用项
	addReference(reference: Omit<ReferenceItem, 'id' | 'createdAt' | 'updatedAt'>): ReferenceItem {
		const now = new Date().toISOString();
		const newReference: ReferenceItem = {
			...reference,
			id: `ref-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
			createdAt: now,
			updatedAt: now
		};
		this.references.push(newReference);
		this.saveReferences();
		return newReference;
	}

	// 添加标签组
	addGroup(name: string): ReferenceGroup {
		const now = new Date().toISOString();
		const newGroup: ReferenceGroup = {
			id: `group-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
			name: name,
			createdAt: now,
			updatedAt: now
		};
		this.groups.push(newGroup);
		this.saveReferences();
		return newGroup;
	}

	// 获取所有引用项
	getReferences(): ReferenceItem[] {
		return [...this.references];
	}

	// 获取所有标签组
	getGroups(): ReferenceGroup[] {
		return [...this.groups];
	}

	// 更新引用项顺序
	updateOrder(newOrder: string[]): void {
		const newReferences: ReferenceItem[] = [];
		newOrder.forEach(id => {
			const ref = this.references.find(r => r.id === id);
			if (ref) {
				newReferences.push(ref);
			}
		});
		// 添加未在新顺序中的引用项
		this.references.forEach(ref => {
			if (!newOrder.includes(ref.id)) {
				newReferences.push(ref);
			}
		});
		this.references = newReferences;
		this.saveReferences();
	}

	// 更新分组顺序
	updateGroupOrder(newOrder: string[]): void {
		const newGroups: ReferenceGroup[] = [];
		newOrder.forEach(id => {
			const group = this.groups.find(g => g.id === id);
			if (group) {
				newGroups.push(group);
			}
		});
		// 添加未在新顺序中的分组
		this.groups.forEach(group => {
			if (!newOrder.includes(group.id)) {
				newGroups.push(group);
			}
		});
		this.groups = newGroups;
		this.saveReferences();
	}

	// 删除引用项
	deleteReference(id: string): void {
		this.references = this.references.filter(r => r.id !== id);
		this.saveReferences();
	}

	// 删除标签组
	deleteGroup(id: string): void {
		// 移除引用项中对已删除组的引用，将它们改为无分组
		this.references = this.references.map(ref => {
			if (ref.groupId === id) {
				const updatedRef = { ...ref };
				delete updatedRef.groupId;
				return updatedRef;
			}
			return ref;
		});
		// 删除组
		this.groups = this.groups.filter(g => g.id !== id);
		this.saveReferences();
	}

	// 更新引用项标题
	updateReferenceTitle(id: string, title: string): void {
		const reference = this.references.find(r => r.id === id);
		if (reference) {
			reference.title = title;
			reference.updatedAt = new Date().toISOString();
			this.saveReferences();
		}
	}
	
	// 更新引用项目标文件路径
	updateReferenceTargetFilePath(id: string, targetFilePath: string): void {
		const reference = this.references.find(r => r.id === id);
		if (reference) {
			reference.targetFilePath = targetFilePath;
			reference.updatedAt = new Date().toISOString();
			this.saveReferences();
		}
	}

	// 更新引用项的标签组
	updateReferenceGroup(id: string, groupId: string | null): void {
		const reference = this.references.find(r => r.id === id);
		if (reference) {
			if (groupId) {
				reference.groupId = groupId;
			} else {
				delete reference.groupId;
			}
			reference.updatedAt = new Date().toISOString();
			this.saveReferences();
		}
	}

	// 获取引用项
	getReferenceById(id: string): ReferenceItem | undefined {
		return this.references.find(r => r.id === id);
	}

	// 获取存储路径
	getStoragePath(): string {
		return this.storagePath;
	}
	
	// 获取文件大小
	private getFileSize(filePath: string): number {
		try {
			const stats = fs.statSync(filePath);
			return stats.size;
		} catch (error) {
			console.error(`无法获取文件大小: ${filePath}`, error);
			return Number.MAX_SAFE_INTEGER; // 如果无法获取大小，则将其视为最大值，这样它会在排序时排到最后
		}
	}
	
	// 在指定文件列表中并行搜索代码片段
	async parallelSearchInFiles(snippet: string, filePaths: vscode.Uri[]): Promise<{ matchCount: number; matchFile?: vscode.Uri; matchStartPosition?: vscode.Position; matchEndPosition?: vscode.Position }> {
		if (!snippet) {
			return { matchCount: 0 };
		}
		
		const MAX_CONCURRENCY = 5; // 最大并发数
		const results: { uri: vscode.Uri; start: vscode.Position; end: vscode.Position }[] = [];
		
		// 将文件路径分批处理
		for (let i = 0; i < filePaths.length; i += MAX_CONCURRENCY) {
			const batch = filePaths.slice(i, i + MAX_CONCURRENCY);
			
			// 并行处理当前批次的文件
			const batchPromises = batch.map(async (file) => {
				try {
					const doc = await vscode.workspace.openTextDocument(file);
					const text = doc.getText();
					const index = text.indexOf(snippet);
					
					if (index !== -1) {
						const startPosition = doc.positionAt(index);
						const endPosition = doc.positionAt(index + snippet.length);
						return { uri: file, start: startPosition, end: endPosition };
					}
				} catch (error) {
					console.error(`无法打开文件: ${file.fsPath}`, error);
				}
				return null;
			});
			
			const batchResults = await Promise.all(batchPromises);
			
			// 收集匹配结果
			for (const result of batchResults) {
				if (result) {
					results.push(result);
					// 如果找到超过1个匹配，提前返回
					if (results.length > 1) {
						return {
							matchCount: results.length,
							matchFile: results[0].uri,
							matchStartPosition: results[0].start,
							matchEndPosition: results[0].end
						};
					}
				}
			}
			
			// 如果已经找到多个匹配，提前返回
			if (results.length > 1) {
				break;
			}
		}
		
		if (results.length === 1) {
			return {
				matchCount: 1,
				matchFile: results[0].uri,
				matchStartPosition: results[0].start,
				matchEndPosition: results[0].end
			};
		} else if (results.length > 1) {
			return {
				matchCount: results.length,
				matchFile: results[0].uri,
				matchStartPosition: results[0].start,
				matchEndPosition: results[0].end
			};
		} else {
			return { matchCount: 0 };
		}
	}
	
	// 层级搜索代码片段
	async hierarchicalSearchSnippet(snippet: string, targetFilePath: string | undefined): Promise<{ matchCount: number; matchFile?: vscode.Uri; matchStartPosition?: vscode.Position; matchEndPosition?: vscode.Position }> {
		if (!snippet) {
			return { matchCount: 0 };
		}
		
		// 获取工作区根路径
		const workspaceFolders = vscode.workspace.workspaceFolders;
		if (!workspaceFolders || workspaceFolders.length === 0) {
			console.warn('警告：当前没有打开任何工作区');
			return { matchCount: 0 };
		}
		
		const workspaceRoot = workspaceFolders[0].uri.fsPath;
		
		// 首先尝试在目标文件路径中精确匹配
		if (targetFilePath) {
			try {
				const targetUri = vscode.Uri.file(targetFilePath);
				const doc = await vscode.workspace.openTextDocument(targetUri);
				const text = doc.getText();
				const index = text.indexOf(snippet);
				
				if (index !== -1) {
					const startPosition = doc.positionAt(index);
					const endPosition = doc.positionAt(index + snippet.length);
					return {
						matchCount: 1,
						matchFile: targetUri,
						matchStartPosition: startPosition,
						matchEndPosition: endPosition
					};
				}
			} catch (error) {
				// 如果目标文件不存在或无法打开，继续尝试其他搜索方法
			}
			
			// 在目标文件所在目录搜索同名文件
			const targetDir = path.dirname(targetFilePath);
			const targetFileName = path.basename(targetFilePath);
			
			try {
				const dirFiles = await this.searchFilesInDirectory(targetDir, (fileName) => fileName === targetFileName);
				
				for (const file of dirFiles) {
					if (this.isBinaryFile(file.fsPath)) {
						continue;
					}
					
					try {
						const doc = await vscode.workspace.openTextDocument(file);
						const text = doc.getText();
						const index = text.indexOf(snippet);
						
						if (index !== -1) {
							const startPosition = doc.positionAt(index);
							const endPosition = doc.positionAt(index + snippet.length);
							return {
								matchCount: 1,
								matchFile: file,
								matchStartPosition: startPosition,
								matchEndPosition: endPosition
							};
						}
					} catch (error) {
						console.error(`无法打开文件: ${file.fsPath}`, error);
						continue;
					}
				}
			} catch (error) {
				console.error(`在目标目录中搜索失败: ${targetDir}`, error);
			}
			
			// 尝试层级搜索：从目标文件所在目录开始，逐层向上搜索，但不超过工作区根目录
			const rootPath = workspaceRoot; // 使用工作区根目录作为搜索上限
			let currentDir = targetDir;
			
			// 已搜索过的目录集合，防止重复搜索
			const searchedDirs = new Set<string>();
			
			while (currentDir.startsWith(rootPath) && currentDir !== '.') {
				// 如果当前目录已搜索过，则跳过
				if (searchedDirs.has(currentDir.toLowerCase())) {
					const parentDir = path.dirname(currentDir);
					if (parentDir === currentDir) {
						break;
					}
					currentDir = parentDir;
					continue;
				}
				
				try {
					// 记录当前目录为已搜索
					searchedDirs.add(currentDir.toLowerCase());
					
					// 使用文件系统API搜索当前目录下的所有文件
					const currentDirFiles = await this.searchFilesInDirectory(currentDir);
					
					// 按文件大小排序，从小到大
					const sortedFiles = currentDirFiles.sort((a, b) => {
						const sizeA = this.getFileSize(a.fsPath);
						const sizeB = this.getFileSize(b.fsPath);
						return sizeA - sizeB;
					});
					
					// 过滤二进制文件并进行并行搜索
					const textFiles = sortedFiles.filter(file => !this.isBinaryFile(file.fsPath));
					
					const result = await this.parallelSearchInFiles(snippet, textFiles);
					
					if (result.matchCount > 0) {
						return result; // 找到匹配项，立即返回
					}
				} catch (error) {
					console.error(`在目录中搜索失败: ${currentDir}`, error);
				}
				
				// 移动到上一级目录
				const parentDir = path.dirname(currentDir);
				if (parentDir === currentDir) {
					// 已经到达根目录
					break;
				}
				currentDir = parentDir;
			}
		}
		
		// 如果层级搜索未找到，则进行全局搜索（仅限工作区范围内）
		const allFiles = await this.searchFilesInDirectory(workspaceRoot);
		
		// 按文件大小排序，从小到大
		const sortedAllFiles = allFiles.sort((a, b) => {
			const sizeA = this.getFileSize(a.fsPath);
			const sizeB = this.getFileSize(b.fsPath);
			return sizeA - sizeB;
		});
		
		// 过滤二进制文件并进行并行搜索
		const textFiles = sortedAllFiles.filter(file => !this.isBinaryFile(file.fsPath));
		
		const result = await this.parallelSearchInFiles(snippet, textFiles);
		
		return result;
	}
	
	// 使用文件系统API递归搜索目录中的文件
	private async searchFilesInDirectory(dirPath: string, fileFilter?: (filename: string) => boolean): Promise<vscode.Uri[]> {
		const files: vscode.Uri[] = [];
		
		try {
			const items = fs.readdirSync(dirPath, { withFileTypes: true });
			
			for (const item of items) {
				// 使用 path.join 确保跨平台路径兼容性
				const fullPath = path.join(dirPath, item.name);
				
				if (item.isDirectory()) {
					// 递归搜索子目录，但跳过node_modules和其他不需要的目录
					if (item.name !== 'node_modules' && 
						!item.name.startsWith('.') && 
						!['dist', 'build', 'out', '.git', '.svn', 'target', 'node_modules', '__pycache__', '.vs', '.nuget'].includes(item.name)) {
						
						const subDirFiles = await this.searchFilesInDirectory(fullPath, fileFilter);
						files.push(...subDirFiles);
					}
				} else if (item.isFile()) {
					// 检查文件是否符合过滤条件
					if (!fileFilter || fileFilter(item.name)) {
						files.push(vscode.Uri.file(fullPath));
					}
				}
			}
		} catch (error) {
			console.error(`无法读取目录: ${dirPath}`, error);
		}
		
		return files;
	}
	
	// 检查是否为二进制文件
	private isBinaryFile(filePath: string): boolean {
		const binaryExtensions = new Set([
			// 图片文件
			'.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.tiff', '.tif', 
			'.raw', '.cr2', '.nef', '.orf', '.sr2', '.ico', '.psd', '.ai', '.eps',
			
			// 压缩文件
			'.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz', '.z', '.cab', 
			'.arj', '.lzh', '.ace', '.jar', '.war', '.par', '.pkg', '.deb', '.rpm',
			
			// 可执行文件
			'.exe', '.dll', '.so', '.dylib', '.app', '.bin', '.out', '.com', '.bat',
			'.cmd', '.msi', '.sys', '.drv', '.obj', '.lib', '.o', '.a', '.elf',
			
			// 办公文档类型文件
			'.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.odt', 
			'.ods', '.odp', '.rtf', '.pages', '.numbers', '.key', '.xcf',
			
			// 字体类型文件
			'.ttf', '.otf', '.woff', '.woff2', '.eot', '.fon', '.pcf', '.pfb', '.pfm',
			
			// 色彩文件
			'.icc', '.icm', '.gam', '.vf', '.cub',
			
			// 打印文件
			'.prn', '.ps', '.pcl', '.plp', '.spl', '.eps', '.ai', '.pxl',
			
			// Visual Studio相关文件
			'.suo',  // Visual Studio User Options file
			
			// 其他二进制文件
			'.pk', '.o', '.obj', '.lib', '.dll', '.so', '.dylib', '.class', '.jar', 
			'.war', '.ear', '.swf', '.dat', '.bin', '.dat', '.db', '.sqlite', '.bak',
			'.tmp', '.cache', '.pref', '.sav', '.pak', '.unity3d', '.nib', '.xib',
			
			// 新增的二进制文件类型
			'.px3',
			'.xps',
		]);
		
		const ext = path.extname(filePath).toLowerCase();
		return binaryExtensions.has(ext);
	}
}

// Webview视图提供器
class FileRefTagsViewProvider implements vscode.WebviewViewProvider {
	private _webviewView?: vscode.WebviewView;
	private _dataManager: ReferenceDataManager;

	constructor(private readonly _extensionUri: vscode.Uri, dataManager: ReferenceDataManager) {
		this._dataManager = dataManager;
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
			message => {
				switch (message.command) {
					case 'getReferences':
						this._sendReferences();
						return;
					case 'updateOrder':
						this._dataManager.updateOrder(message.order);
						this._sendReferences();
						return;
					case 'updateGroupOrder':
						this._dataManager.updateGroupOrder(message.order);
						this._sendReferences();
						return;
					case 'deleteReference':
						this._dataManager.deleteReference(message.id);
						this._sendReferences();
						return;
					case 'jumpToReference':
						this._jumpToReference(message.id);
						return;
					case 'showStorageLocation':
						this._showStorageLocation();
						return;
					case 'updateReferenceTitle':
						this._dataManager.updateReferenceTitle(message.id, message.title);
						this._sendReferences();
						return;
					case 'addGroup':
						this._addGroup(message.name);
						return;
					case 'deleteGroup':
						this._dataManager.deleteGroup(message.id);
						this._sendReferences();
						return;
					case 'updateReferenceGroup':
						this._dataManager.updateReferenceGroup(message.id, message.groupId);
						this._sendReferences();
						return;
					case 'copyReferenceUri':
						this._copyReferenceUri(message.id);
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
	private _sendReferences(): void {
		if (this._webviewView) {
			this._webviewView.webview.postMessage({
				command: 'updateReferences',
				references: this._dataManager.getReferences(),
				groups: this._dataManager.getGroups()
			});
		}
	}

	// 添加标签组
	private _addGroup(name: string): void {
		this._dataManager.addGroup(name);
		this._sendReferences();
	}

	// 跳转到引用位置
	private async _jumpToReference(id: string): Promise<void> {
		const references = this._dataManager.getReferences();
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

	// 复制引用项的URI
	private async _copyReferenceUri(id: string): Promise<void> {
		const reference = this._dataManager.getReferenceById(id);
		if (!reference) {
			vscode.window.showErrorMessage('找不到对应的引用项');
			return;
		}

		try {
			// 构建URI
			const scheme = vscode.env.uriScheme || 'vscode';
			const baseUrl = `${scheme}://lirentech.file-ref-tags`;
			const params = new URLSearchParams();

			// 根据引用项类型添加参数
			if (reference.filePath) {
				params.append('filePath', reference.filePath);
			}
			if (reference.snippet) {
				params.append('snippet', reference.snippet);
			}

			const queryString = params.toString();
			const uri = queryString ? `${baseUrl}?${queryString}` : baseUrl;

			// 复制到剪贴板
			await vscode.env.clipboard.writeText(uri);
			vscode.window.showInformationMessage('引用项URI已复制到剪贴板');
		} catch (error) {
			console.error('Failed to copy reference URI:', error);
			vscode.window.showErrorMessage('复制引用项URI失败');
		}
	}

	// 通知webview更新引用数据
	notifyUpdate(): void {
		this._sendReferences();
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
		
		// 使用新的层级搜索方法
		let result;
		if (reference.targetFilePath) {
			result = await this._dataManager.hierarchicalSearchSnippet(snippet, reference.targetFilePath);
		} else {
			// 如果没有目标文件路径，仍然进行全局搜索
			const files = await vscode.workspace.findFiles('**/*', '**/node_modules/**', 10000);
			result = await this._dataManager.parallelSearchInFiles(snippet, files);
		}

		console.log('匹配数量:', result.matchCount);

		if (result.matchCount === 1 && result.matchFile && result.matchStartPosition && result.matchEndPosition) {
			const textEditor = await vscode.window.showTextDocument(result.matchFile);
			const range = new vscode.Range(result.matchStartPosition, result.matchEndPosition);
			await vscode.window.showTextDocument(result.matchFile, { selection: range });
			// 确保选中的内容可见
			await textEditor.revealRange(range, vscode.TextEditorRevealType.InCenter);
			
			// 更新记录的文件路径
			if (reference.targetFilePath !== result.matchFile.fsPath) {
				this._dataManager.updateReferenceTargetFilePath(reference.id, result.matchFile.fsPath);
			}
		} else if (result.matchCount === 0) {
			vscode.window.showWarningMessage('未找到匹配的代码片段');
		} else {
			vscode.window.showWarningMessage('代码片段已不是全局唯一');
		}
	}
}

// This method is called when your extension is activated
// Your extension is activated the very first time the command is executed
export function activate(context: vscode.ExtensionContext) {

	// Use the console to output diagnostic information (console.log) and errors (console.error)
	// This line of code will only be executed once when your extension is activated
	console.log('Congratulations, your extension "file-ref-tags" is now active!');

	// 初始化数据管理器
	const dataManager = new ReferenceDataManager(context);

	// 创建视图提供器
	const webviewViewProvider = new FileRefTagsViewProvider(context.extensionUri, dataManager);
	context.subscriptions.push(
		vscode.window.registerWebviewViewProvider('file-ref-tags.list-view', webviewViewProvider)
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

			// 使用数据管理器的并行搜索方法
			const result = await dataManager.parallelSearchInFiles(snippet, files);

			console.log('匹配数量:', result.matchCount);

			if (result.matchCount === 1 && result.matchFile && result.matchStartPosition && result.matchEndPosition) {
				const textEditor = await vscode.window.showTextDocument(result.matchFile);
				const range = new vscode.Range(result.matchStartPosition, result.matchEndPosition);
				await vscode.window.showTextDocument(result.matchFile, { selection: range });
				// 确保选中的内容可见
				await textEditor.revealRange(range, vscode.TextEditorRevealType.InCenter);
			} else if (result.matchCount === 0) {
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
		dataManager.addReference({
			type: 'file',
			title: fileName,
			filePath: filePath
		});

		// 通知webview更新
		webviewViewProvider.notifyUpdate();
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
		dataManager.addReference({
			type: 'file-snippet',
			title: title,
			filePath: filePath,
			snippet: snippet
		});

		// 通知webview更新
		webviewViewProvider.notifyUpdate();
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
		const newReference = dataManager.addReference({
			type: 'global-snippet',
			title: title,
			snippet: snippet,
			targetFilePath: filePath  // 记录当前文件路径
		});

		// 通知webview更新
		webviewViewProvider.notifyUpdate();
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
			dataManager.addReference({
				type: 'comment',
				title: comment.trim()
			});

			// 通知webview更新
			webviewViewProvider.notifyUpdate();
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
			dataManager.addGroup(groupName.trim());
			// 通知webview更新
			webviewViewProvider.notifyUpdate();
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
}

// This method is called when your extension is deactivated
export function deactivate() { }