import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { StorageManager, WorkspaceData } from '../storage/StorageManager';
import { ReferenceItem, ReferenceGroup } from '../types/referenct';
import { ErrorHandler } from '../utils/ErrorHandler';

/**
 * MigrationResult 接口定义迁移操作的结果
 */
export interface MigrationResult {
	success: boolean;
	migratedCount: number;
	errors: string[];
}

/**
 * LegacyData 接口定义旧格式的数据结构
 */
interface LegacyData {
	references?: ReferenceItem[];
	groups?: ReferenceGroup[];
}

/**
 * MigrationManager 负责数据迁移和向后兼容
 * 支持从旧格式数据迁移到新的工作区隔离格式
 */
export class MigrationManager {
	private storageManager: StorageManager;
	private context: vscode.ExtensionContext;

	constructor(context: vscode.ExtensionContext, storageManager: StorageManager) {
		this.context = context;
		this.storageManager = storageManager;
		ErrorHandler.logInfo('MigrationManager initialized');
	}

	/**
	 * 检测是否需要迁移
	 * 检查旧格式数据文件是否存在
	 */
	needsMigration(): boolean {
		try {
			// 检查全局存储中是否存在旧格式数据
			const legacyPath = this.getLegacyDataPath();
			
			if (!fs.existsSync(legacyPath)) {
				return false;
			}

			// 读取文件内容检查是否为旧格式
			const data = fs.readFileSync(legacyPath, 'utf8');
			const parsedData = JSON.parse(data);

			// 如果数据不包含 workspaceId 字段，则认为是旧格式
			if (this.isLegacyFormat(parsedData)) {
				ErrorHandler.logInfo('Legacy data detected, migration needed', { legacyPath });
				return true;
			}

			return false;
		} catch (error) {
			ErrorHandler.logError('Error checking for migration need', error);
			return false;
		}
	}

	/**
	 * 执行数据迁移
	 * 将旧格式数据迁移到当前工作区
	 */
	async migrate(targetWorkspaceId: string | null): Promise<MigrationResult> {
		const result: MigrationResult = {
			success: false,
			migratedCount: 0,
			errors: []
		};

		ErrorHandler.logInfo('Starting migration', { targetWorkspaceId });

		try {
			// 读取旧格式数据
			const legacyPath = this.getLegacyDataPath();
			
			if (!fs.existsSync(legacyPath)) {
				const error = 'Legacy data file does not exist';
				result.errors.push(error);
				ErrorHandler.logWarning(error, { legacyPath });
				return result;
			}

			// 创建备份
			await this.createLegacyBackup();

			// 读取并解析旧数据
			const legacyDataContent = await fs.promises.readFile(legacyPath, 'utf8');
			const legacyData = JSON.parse(legacyDataContent) as LegacyData;

			// 验证数据格式
			if (!this.isLegacyFormat(legacyData)) {
				const error = 'Data is not in legacy format';
				result.errors.push(error);
				ErrorHandler.logWarning(error);
				return result;
			}

			// 转换数据格式
			const references = legacyData.references || [];
			const groups = legacyData.groups || [];

			ErrorHandler.logInfo('Migrating data', {
				referencesCount: references.length,
				groupsCount: groups.length
			});

			// 保存到新格式（使用 StorageManager）
			await this.storageManager.saveWorkspaceData(targetWorkspaceId, {
				references,
				groups
			});

			// 迁移成功
			result.success = true;
			result.migratedCount = references.length + groups.length;

			const migratedPath = `${legacyPath}.migrated`;
			await fs.promises.rename(legacyPath, migratedPath);

			ErrorHandler.logInfo('Migration completed successfully', {
				migratedCount: result.migratedCount,
				targetWorkspaceId
			});

		} catch (error) {
			result.success = false;
			const errorMessage = `Migration failed: ${error instanceof Error ? error.message : String(error)}`;
			result.errors.push(errorMessage);
			ErrorHandler.logError('Migration error', error, { targetWorkspaceId });

			// 尝试回滚
			try {
				await this.rollback();
				ErrorHandler.logInfo('Migration rollback completed');
			} catch (rollbackError) {
				const rollbackErrorMessage = `Rollback failed: ${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`;
				result.errors.push(rollbackErrorMessage);
				ErrorHandler.logError('Rollback error', rollbackError);
			}
		}

		return result;
	}

	/**
	 * 回滚迁移
	 * 恢复原始数据文件
	 */
	async rollback(): Promise<void> {
		try {
			const legacyPath = this.getLegacyDataPath();
			const backupPath = this.getLegacyBackupPath();

			// 检查备份文件是否存在
			if (!fs.existsSync(backupPath)) {
				ErrorHandler.logWarning('Backup file does not exist, cannot rollback', { backupPath });
				return;
			}

			// 恢复备份文件
			await fs.promises.copyFile(backupPath, legacyPath);
			
			ErrorHandler.logInfo('Migration rollback completed');
		} catch (error) {
			ErrorHandler.logError('Rollback error', error);
			throw error;
		}
	}

	/**
	 * 获取旧格式数据文件路径
	 */
	private getLegacyDataPath(): string {
		// 旧格式数据存储在全局存储中
		return path.join(
			this.context.globalStorageUri.fsPath,
			'references.json'
		);
	}

	/**
	 * 获取旧格式数据备份路径
	 */
	private getLegacyBackupPath(): string {
		return path.join(
			this.context.globalStorageUri.fsPath,
			'migration',
			'legacy-references.json.backup'
		);
	}

	/**
	 * 创建旧格式数据的备份
	 */
	private async createLegacyBackup(): Promise<void> {
		try {
			const legacyPath = this.getLegacyDataPath();
			const backupPath = this.getLegacyBackupPath();

			// 确保备份目录存在
			const backupDir = path.dirname(backupPath);
			await fs.promises.mkdir(backupDir, { recursive: true });

			// 复制文件
			if (fs.existsSync(legacyPath)) {
				await fs.promises.copyFile(legacyPath, backupPath);
				ErrorHandler.logInfo('Legacy data backup created', { backupPath });
			}
		} catch (error) {
			ErrorHandler.logError('Failed to create legacy backup', error);
			throw error;
		}
	}

	/**
	 * 检查数据是否为旧格式
	 * 旧格式：包含 references 和 groups，但不包含 version 和 workspaceId
	 */
	private isLegacyFormat(data: any): data is LegacyData {
		if (!data || typeof data !== 'object') {
			return false;
		}

		// 如果包含 version 和 workspaceId，则是新格式
		if ('version' in data && 'workspaceId' in data) {
			return false;
		}

		// 如果包含 references 或 groups，则可能是旧格式
		if ('references' in data || 'groups' in data) {
			return true;
		}

		// 如果是纯数组，也可能是更旧的格式（仅引用数组）
		if (Array.isArray(data)) {
			return true;
		}

		return false;
	}

	/**
	 * 获取迁移状态信息
	 */
	getMigrationStatus(): {
		needsMigration: boolean;
		legacyDataExists: boolean;
		backupExists: boolean;
	} {
		const legacyPath = this.getLegacyDataPath();
		const backupPath = this.getLegacyBackupPath();

		return {
			needsMigration: this.needsMigration(),
			legacyDataExists: fs.existsSync(legacyPath),
			backupExists: fs.existsSync(backupPath)
		};
	}
}
