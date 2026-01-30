import * as assert from 'assert';
import { ErrorHandler } from '../utils/ErrorHandler';

suite('ErrorHandler Test Suite', () => {
	
	setup(() => {
		// 初始化 ErrorHandler
		ErrorHandler.initialize();
	});

	teardown(() => {
		// 清理资源
		ErrorHandler.dispose();
	});

	test('应该成功初始化输出通道', () => {
		const outputChannel = ErrorHandler.getOutputChannel();
		assert.ok(outputChannel, 'Output channel should be created');
	});

	test('应该记录信息日志', () => {
		// 这个测试主要验证不会抛出错误
		assert.doesNotThrow(() => {
			ErrorHandler.logInfo('Test info message');
		});
	});

	test('应该记录带上下文的信息日志', () => {
		assert.doesNotThrow(() => {
			ErrorHandler.logInfo('Test info with context', { key: 'value' });
		});
	});

	test('应该记录警告日志', () => {
		assert.doesNotThrow(() => {
			ErrorHandler.logWarning('Test warning message');
		});
	});

	test('应该记录错误日志', () => {
		const error = new Error('Test error');
		assert.doesNotThrow(() => {
			ErrorHandler.logError('Test error message', error);
		});
	});

	test('应该记录错误日志（非Error对象）', () => {
		assert.doesNotThrow(() => {
			ErrorHandler.logError('Test error message', 'string error');
		});
	});

	test('应该处理错误并记录', () => {
		const error = new Error('Test error');
		assert.doesNotThrow(() => {
			ErrorHandler.handleError('Test error handling', error, {
				showUser: false
			});
		});
	});

	test('应该处理警告并记录', () => {
		assert.doesNotThrow(() => {
			ErrorHandler.handleWarning('Test warning', {
				showUser: false
			});
		});
	});

	test('应该包装同步函数并捕获错误', () => {
		const result = ErrorHandler.wrap(
			() => {
				throw new Error('Test error');
			},
			'Test sync function error',
			{
				showUser: false,
				fallback: 'fallback value'
			}
		);
		
		assert.strictEqual(result, 'fallback value', 'Should return fallback value on error');
	});

	test('应该包装同步函数并返回正常结果', () => {
		const result = ErrorHandler.wrap(
			() => {
				return 'success';
			},
			'Test sync function',
			{
				showUser: false
			}
		);
		
		assert.strictEqual(result, 'success', 'Should return normal result');
	});

	test('应该包装异步函数并捕获错误', async () => {
		const result = await ErrorHandler.wrapAsync(
			async () => {
				throw new Error('Test async error');
			},
			'Test async function error',
			{
				showUser: false,
				fallback: 'async fallback'
			}
		);
		
		assert.strictEqual(result, 'async fallback', 'Should return fallback value on async error');
	});

	test('应该包装异步函数并返回正常结果', async () => {
		const result = await ErrorHandler.wrapAsync(
			async () => {
				return 'async success';
			},
			'Test async function',
			{
				showUser: false
			}
		);
		
		assert.strictEqual(result, 'async success', 'Should return normal async result');
	});

	test('应该支持重试机制', async () => {
		let attemptCount = 0;
		
		const result = await ErrorHandler.wrapAsync(
			async () => {
				attemptCount++;
				if (attemptCount < 3) {
					throw new Error('Retry test error');
				}
				return 'success after retries';
			},
			'Test retry mechanism',
			{
				showUser: false,
				retry: {
					maxAttempts: 3,
					delay: 10
				}
			}
		);
		
		assert.strictEqual(attemptCount, 3, 'Should attempt 3 times');
		assert.strictEqual(result, 'success after retries', 'Should succeed after retries');
	});

	test('应该在所有重试失败后返回fallback', async () => {
		let attemptCount = 0;
		
		const result = await ErrorHandler.wrapAsync(
			async () => {
				attemptCount++;
				throw new Error('Always fail');
			},
			'Test retry failure',
			{
				showUser: false,
				fallback: 'fallback after all retries',
				retry: {
					maxAttempts: 3,
					delay: 10
				}
			}
		);
		
		assert.strictEqual(attemptCount, 3, 'Should attempt 3 times');
		assert.strictEqual(result, 'fallback after all retries', 'Should return fallback after all retries fail');
	});

	test('应该显示输出通道', () => {
		assert.doesNotThrow(() => {
			ErrorHandler.showOutputChannel();
		});
	});

	test('应该正确处理带堆栈跟踪的错误', () => {
		const error = new Error('Error with stack');
		error.stack = 'Stack trace line 1\nStack trace line 2';
		
		assert.doesNotThrow(() => {
			ErrorHandler.logError('Test error with stack', error);
		});
	});

	test('应该正确处理没有堆栈跟踪的错误', () => {
		const error = new Error('Error without stack');
		delete error.stack;
		
		assert.doesNotThrow(() => {
			ErrorHandler.logError('Test error without stack', error);
		});
	});
});
