import * as vscode from 'vscode';

/**
 * ErrorHandler 提供集中的错误处理和日志记录功能
 * 支持错误恢复、用户通知和详细日志记录
 */
export class ErrorHandler {
	private static outputChannel: vscode.OutputChannel | null = null;
	private static readonly CHANNEL_NAME = 'File Ref Tags';

	/**
	 * 初始化错误处理器
	 * 创建输出通道用于日志记录
	 */
	static initialize(): void {
		if (!this.outputChannel) {
			this.outputChannel = vscode.window.createOutputChannel(this.CHANNEL_NAME);
		}
	}

	/**
	 * 获取输出通道
	 */
	static getOutputChannel(): vscode.OutputChannel {
		if (!this.outputChannel) {
			this.initialize();
		}
		return this.outputChannel!;
	}

	/**
	 * 记录信息日志
	 */
	static logInfo(message: string, context?: any): void {
		const timestamp = new Date().toISOString();
		const logMessage = `[INFO] [${timestamp}] ${message}`;
		
		if (this.outputChannel) {
			this.outputChannel.appendLine(logMessage);
			if (context) {
				this.outputChannel.appendLine(`Context: ${JSON.stringify(context, null, 2)}`);
			}
		}
		
		console.log(logMessage, context);
	}

	/**
	 * 记录警告日志
	 */
	static logWarning(message: string, context?: any): void {
		const timestamp = new Date().toISOString();
		const logMessage = `[WARN] [${timestamp}] ${message}`;
		
		if (this.outputChannel) {
			this.outputChannel.appendLine(logMessage);
			if (context) {
				this.outputChannel.appendLine(`Context: ${JSON.stringify(context, null, 2)}`);
			}
		}
		
		console.warn(logMessage, context);
	}

	/**
	 * 记录错误日志
	 */
	static logError(message: string, error?: Error | unknown, context?: any): void {
		const timestamp = new Date().toISOString();
		const logMessage = `[ERROR] [${timestamp}] ${message}`;
		
		if (this.outputChannel) {
			this.outputChannel.appendLine(logMessage);
			
			if (error) {
				if (error instanceof Error) {
					this.outputChannel.appendLine(`Error: ${error.message}`);
					if (error.stack) {
						this.outputChannel.appendLine(`Stack trace:\n${error.stack}`);
					}
				} else {
					this.outputChannel.appendLine(`Error: ${String(error)}`);
				}
			}
			
			if (context) {
				this.outputChannel.appendLine(`Context: ${JSON.stringify(context, null, 2)}`);
			}
		}
		
		console.error(logMessage, error, context);
	}

	/**
	 * 处理错误并显示用户友好的错误消息
	 */
	static handleError(
		message: string,
		error: Error | unknown,
		options?: {
			showUser?: boolean;
			context?: any;
			actions?: Array<{ title: string; action: () => void }>;
		}
	): void {
		// 记录错误日志
		this.logError(message, error, options?.context);

		// 显示用户通知
		if (options?.showUser !== false) {
			const errorMessage = error instanceof Error ? error.message : String(error);
			const fullMessage = `${message}: ${errorMessage}`;
			
			if (options?.actions && options.actions.length > 0) {
				// 显示带操作按钮的错误消息
				const actionTitles = options.actions.map(a => a.title);
				vscode.window.showErrorMessage(fullMessage, ...actionTitles).then(selected => {
					if (selected) {
						const action = options.actions!.find(a => a.title === selected);
						if (action) {
							action.action();
						}
					}
				});
			} else {
				vscode.window.showErrorMessage(fullMessage);
			}
		}
	}

	/**
	 * 处理警告并显示用户友好的警告消息
	 */
	static handleWarning(
		message: string,
		options?: {
			showUser?: boolean;
			context?: any;
		}
	): void {
		// 记录警告日志
		this.logWarning(message, options?.context);

		// 显示用户通知
		if (options?.showUser !== false) {
			vscode.window.showWarningMessage(message);
		}
	}

	/**
	 * 显示输出通道
	 */
	static showOutputChannel(): void {
		if (this.outputChannel) {
			this.outputChannel.show();
		}
	}

	/**
	 * 清理资源
	 */
	static dispose(): void {
		if (this.outputChannel) {
			this.outputChannel.dispose();
			this.outputChannel = null;
		}
	}

	/**
	 * 包装异步函数，自动处理错误
	 */
	static async wrapAsync<T>(
		fn: () => Promise<T>,
		errorMessage: string,
		options?: {
			showUser?: boolean;
			context?: any;
			fallback?: T;
			retry?: {
				maxAttempts: number;
				delay: number;
			};
		}
	): Promise<T | undefined> {
		let lastError: Error | unknown;
		const maxAttempts = options?.retry?.maxAttempts || 1;
		const delay = options?.retry?.delay || 0;

		for (let attempt = 1; attempt <= maxAttempts; attempt++) {
			try {
				return await fn();
			} catch (error) {
				lastError = error;
				
				if (attempt < maxAttempts) {
					this.logWarning(
						`${errorMessage} (attempt ${attempt}/${maxAttempts}), retrying...`,
						{ error, context: options?.context }
					);
					
					if (delay > 0) {
						await new Promise(resolve => setTimeout(resolve, delay));
					}
				}
			}
		}

		// 所有尝试都失败
		this.handleError(errorMessage, lastError!, {
			showUser: options?.showUser,
			context: options?.context
		});

		return options?.fallback;
	}

	/**
	 * 包装同步函数，自动处理错误
	 */
	static wrap<T>(
		fn: () => T,
		errorMessage: string,
		options?: {
			showUser?: boolean;
			context?: any;
			fallback?: T;
		}
	): T | undefined {
		try {
			return fn();
		} catch (error) {
			this.handleError(errorMessage, error, {
				showUser: options?.showUser,
				context: options?.context
			});
			return options?.fallback;
		}
	}
}
