import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { ReferenceItem, ReferenceGroup } from '../types/referenct';
import { ErrorHandler } from '../utils/ErrorHandler';

/**
 * WorkspaceData 接口定义工作区存储的数据格式
 */
export interface WorkspaceData {
	version: string; // 数据格式版本，用于未来迁移
	workspaceId: string; // 工作区标识符
	references: ReferenceItem[];
	groups: ReferenceGroup[];
	metadata: {
		createdAt: string;
		updatedAt: string;
	};
}

/**
 * StorageManager 负责数据的持久化和读取
 * 支持错误恢复、重试机制和备份功能
 */
export class StorageManager {
	private context: vscode.ExtensionContext;
	private retryCount: number = 3;
	private retryDelay: number = 100; // 毫秒

	constructor(context: vscode.ExtensionContext) {
		this.context = context;
		ErrorHandler.logInfo('StorageManager initialized');
	}

	/**
	 * 获取工作区的存储路径
	 * 格式：<storageUri>/workspaces/<workspaceId>/references.json
	 */
	getWorkspaceStoragePath(workspaceId: string): string {
		try {
			if (!this.context.storageUri) {
				throw new Error('Storage URI is not available');
			}
			const storagePath = path.join(
				this.context.storageUri.fsPath,
				'workspaces',
				workspaceId,
				'references.json'
			);
			return storagePath;
		} catch (error) {
			ErrorHandler.handleError('Failed to get workspace storage path', error, {
				showUser: false,
				context: { workspaceId }
			});
			throw error;
		}
	}

	/**
	 * 获取全局存储路径（无工作区模式）
	 * 格式：<globalStorageUri>/references.json
	 */
	getGlobalStoragePath(): string {
		const storagePath = path.join(
			this.context.globalStorageUri.fsPath,
			'references.json'
		);
		return storagePath;
	}

	/**
	 * 加载工作区的引用数据
	 * 支持错误恢复和备份文件读取
	 */
	async loadWorkspaceData(workspaceId: string | null, isRetry: boolean = false): Promise<{
		references: ReferenceItem[];
		groups: ReferenceGroup[];
	}> {
		try {
			const storagePath = workspaceId
				? this.getWorkspaceStoragePath(workspaceId)
				: this.getGlobalStoragePath();

			ErrorHandler.logInfo('Loading workspace data', { workspaceId, storagePath });

			// 检查文件是否存在
			if (!fs.existsSync(storagePath)) {
				// 文件不存在，返回空数据（首次使用）
				ErrorHandler.logInfo('Storage file does not exist, returning empty data', { storagePath });
				return {
					references: [],
					groups: []
				};
			}

			// 读取文件内容
			const data = await fs.promises.readFile(storagePath, 'utf8');
			const parsedData = JSON.parse(data);

			// 验证数据格式
			if (this.isWorkspaceData(parsedData)) {
				// 新格式数据
				ErrorHandler.logInfo('Loaded workspace data (new format)', {
					workspaceId,
					referencesCount: parsedData.references?.length || 0,
					groupsCount: parsedData.groups?.length || 0
				});
				return {
					references: parsedData.references || [],
					groups: parsedData.groups || []
				};
			} else if (this.isLegacyData(parsedData)) {
				// 旧格式数据（向后兼容）
				ErrorHandler.logWarning('Loaded workspace data (legacy format)', {
					workspaceId,
					referencesCount: parsedData.references?.length || 0,
					groupsCount: parsedData.groups?.length || 0
				});
				return {
					references: parsedData.references || [],
					groups: parsedData.groups || []
				};
			} else if (Array.isArray(parsedData)) {
				// 更旧的格式（仅引用数组）
				ErrorHandler.logWarning('Loaded workspace data (old array format)', {
					workspaceId,
					referencesCount: parsedData.length
				});
				return {
					references: parsedData,
					groups: []
				};
			}

			// 数据格式无法识别，返回空数据
			ErrorHandler.logWarning('Unknown data format, returning empty data', { workspaceId });
			return {
				references: [],
				groups: []
			};
		} catch (error) {
			// 处理各种错误情况
			if (error instanceof SyntaxError && !isRetry) {
				// JSON 解析错误，尝试从备份恢复（仅在非重试时）
				ErrorHandler.logError('Failed to parse data file, attempting to restore from backup', error, { workspaceId });
				const restored = await this.restoreFromBackup(workspaceId);
				if (restored) {
					// 递归调用以加载恢复的数据，标记为重试
					return this.loadWorkspaceData(workspaceId, true);
				}
			} else if ((error as NodeJS.ErrnoException).code === 'EACCES') {
				// 权限不足
				ErrorHandler.handleError('Permission denied when reading data file', error, {
					showUser: true,
					context: { workspaceId }
				});
			} else {
				// 其他错误
				ErrorHandler.handleError('Failed to load workspace data', error, {
					showUser: false,
					context: { workspaceId }
				});
			}

			// 返回空数据
			return {
				references: [],
				groups: []
			};
		}
	}

	/**
	 * 保存工作区的引用数据
	 * 支持重试机制
	 */
	async saveWorkspaceData(
		workspaceId: string | null,
		data: {
			references: ReferenceItem[];
			groups: ReferenceGroup[];
		}
	): Promise<void> {
		const storagePath = workspaceId
			? this.getWorkspaceStoragePath(workspaceId)
			: this.getGlobalStoragePath();

		ErrorHandler.logInfo('Saving workspace data', {
			workspaceId,
			storagePath,
			referencesCount: data.references.length,
			groupsCount: data.groups.length
		});

		try {
			// 确保存储目录存在
			const storageDir = path.dirname(storagePath);
			await fs.promises.mkdir(storageDir, { recursive: true });

			// 创建备份（如果文件已存在）
			if (fs.existsSync(storagePath)) {
				await this.createBackup(workspaceId);
			}

			// 构建完整的数据结构
			const now = new Date().toISOString();
			const workspaceData: WorkspaceData = {
				version: '1.0',
				workspaceId: workspaceId || 'global',
				references: data.references,
				groups: data.groups,
				metadata: {
					createdAt: now,
					updatedAt: now
				}
			};

			// 尝试写入文件，支持重试
			let lastError: Error | null = null;
			for (let attempt = 0; attempt < this.retryCount; attempt++) {
				try {
					await fs.promises.writeFile(
						storagePath,
						JSON.stringify(workspaceData, null, 2),
						'utf8'
					);
					// 写入成功，返回
					ErrorHandler.logInfo('Workspace data saved successfully', { workspaceId, attempt: attempt + 1 });
					return;
				} catch (error) {
					lastError = error as Error;
					ErrorHandler.logError(
						`Failed to save workspace data (attempt ${attempt + 1}/${this.retryCount})`,
						error,
						{ workspaceId, storagePath }
					);

					// 如果不是最后一次尝试，等待后重试
					if (attempt < this.retryCount - 1) {
						await this.delay(this.retryDelay);
					}
				}
			}

			// 所有重试失败，通知用户
			const errorMessage = `无法保存引用数据：${lastError?.message || '未知错误'}。数据已保留在内存中。`;
			ErrorHandler.handleError('Failed to save workspace data after all retries', lastError!, {
				showUser: true,
				context: { workspaceId },
				actions: [
					{
						title: '查看日志',
						action: () => ErrorHandler.showOutputChannel()
					}
				]
			});
			throw lastError || new Error('Failed to save workspace data after retries');
		} catch (error) {
			// 如果是我们自己抛出的错误，直接重新抛出
			if (error instanceof Error && error.message.includes('Failed to save workspace data after retries')) {
				throw error;
			}
			// 其他错误（如目录创建失败）
			ErrorHandler.handleError('Failed to save workspace data', error, {
				showUser: true,
				context: { workspaceId }
			});
			throw error;
		}
	}

	/**
	 * 创建备份文件
	 */
	async createBackup(workspaceId: string | null): Promise<void> {
		try {
			const storagePath = workspaceId
				? this.getWorkspaceStoragePath(workspaceId)
				: this.getGlobalStoragePath();
			const backupPath = `${storagePath}.backup`;

			// 检查原文件是否存在
			if (fs.existsSync(storagePath)) {
				await fs.promises.copyFile(storagePath, backupPath);
				ErrorHandler.logInfo('Backup created', { workspaceId, backupPath });
			}
		} catch (error) {
			ErrorHandler.logError('Failed to create backup', error, { workspaceId });
			// 备份失败不应阻止主操作，只记录错误
		}
	}

	/**
	 * 从备份恢复数据
	 */
	async restoreFromBackup(workspaceId: string | null): Promise<boolean> {
		try {
			const storagePath = workspaceId
				? this.getWorkspaceStoragePath(workspaceId)
				: this.getGlobalStoragePath();
			const backupPath = `${storagePath}.backup`;

			// 检查备份文件是否存在
			if (!fs.existsSync(backupPath)) {
				ErrorHandler.logWarning('Backup file does not exist', { workspaceId, backupPath });
				return false;
			}

			// 恢复备份
			await fs.promises.copyFile(backupPath, storagePath);
			ErrorHandler.logInfo('Successfully restored from backup', { workspaceId });
			return true;
		} catch (error) {
			ErrorHandler.logError('Failed to restore from backup', error, { workspaceId });
			return false;
		}
	}

	/**
	 * 延迟函数（用于重试机制）
	 */
	private delay(ms: number): Promise<void> {
		return new Promise(resolve => setTimeout(resolve, ms));
	}

	/**
	 * 检查数据是否为 WorkspaceData 格式
	 */
	private isWorkspaceData(data: any): data is WorkspaceData {
		return (
			data &&
			typeof data === 'object' &&
			'version' in data &&
			'workspaceId' in data &&
			'references' in data &&
			'groups' in data &&
			'metadata' in data
		);
	}

	/**
	 * 检查数据是否为旧格式（包含 references 和 groups）
	 */
	private isLegacyData(data: any): boolean {
		return (
			data &&
			typeof data === 'object' &&
			'references' in data &&
			'groups' in data &&
			Array.isArray(data.references) &&
			Array.isArray(data.groups)
		);
	}
}
