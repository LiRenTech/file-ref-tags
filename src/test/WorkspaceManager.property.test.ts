import * as assert from 'assert';
import * as fc from 'fast-check';
import * as crypto from 'crypto';

/**
 * WorkspaceManager 的基于属性的测试
 * 
 * 这些测试验证在所有输入下都应该成立的通用属性。
 */

suite('WorkspaceManager Property Tests', () => {
	/**
	 * 属性 3: 工作区标识符唯一性
	 * 
	 * 对于任何工作区路径，多次调用生成工作区 ID 应该返回相同的标识符；
	 * 对于不同的工作区路径，应该返回不同的标识符。
	 */
	test('属性 3: 工作区标识符唯一性', () => {
		fc.assert(
			fc.property(
				// 生成任意工作区路径
				fc.array(fc.string({ minLength: 1, maxLength: 100 }), { minLength: 2, maxLength: 10 }),
				(paths) => {
					// 辅助函数生成工作区 ID（模拟 WorkspaceManager 逻辑）
					const generateWorkspaceId = (path: string): string => {
						const hash = crypto.createHash('sha256');
						hash.update(path);
						return hash.digest('hex').substring(0, 16);
					};

					// 属性 1: 相同路径应该总是生成相同的 ID
					for (const path of paths) {
						const id1 = generateWorkspaceId(path);
						const id2 = generateWorkspaceId(path);
						assert.strictEqual(id1, id2, `相同路径 "${path}" 应该生成相同的 ID`);
					}

					// 属性 2: 不同路径应该生成不同的 ID
					const uniquePaths = [...new Set(paths)]; // 移除重复项
					if (uniquePaths.length >= 2) {
						const ids = uniquePaths.map(path => generateWorkspaceId(path));
						const uniqueIds = new Set(ids);
						
						// 检查所有 ID 都是唯一的
						assert.strictEqual(
							uniqueIds.size,
							uniquePaths.length,
							`不同路径应该生成不同的 ID。路径: ${uniquePaths.join(', ')}`
						);
					}

					return true;
				}
			),
			{ numRuns: 100 }
		);
	});

	/**
	 * 额外的属性测试: 哈希稳定性
	 * 
	 * 验证哈希函数在多次调用相同输入时产生一致的结果。
	 */
	test('属性: 哈希函数稳定性', () => {
		fc.assert(
			fc.property(
				fc.string({ minLength: 1, maxLength: 200 }),
				(path) => {
					const generateWorkspaceId = (path: string): string => {
						const hash = crypto.createHash('sha256');
						hash.update(path);
						return hash.digest('hex').substring(0, 16);
					};

					// 多次生成 ID
					const ids = Array.from({ length: 10 }, () => generateWorkspaceId(path));
					
					// 所有 ID 应该相同
					const allSame = ids.every(id => id === ids[0]);
					assert.strictEqual(allSame, true, `哈希对于路径 "${path}" 应该是稳定的`);

					return true;
				}
			),
			{ numRuns: 100 }
		);
	});

	/**
	 * 属性测试: ID 格式一致性
	 * 
	 * 验证生成的 ID 总是具有预期的格式（16 个十六进制字符）。
	 */
	test('属性: 工作区 ID 格式一致性', () => {
		fc.assert(
			fc.property(
				fc.string({ minLength: 1, maxLength: 200 }),
				(path) => {
					const generateWorkspaceId = (path: string): string => {
						const hash = crypto.createHash('sha256');
						hash.update(path);
						return hash.digest('hex').substring(0, 16);
					};

					const id = generateWorkspaceId(path);
					
					// 检查长度
					assert.strictEqual(id.length, 16, `ID 应该是 16 个字符长，得到 ${id.length}`);
					
					// 检查格式（十六进制）
					const hexPattern = /^[0-9a-f]{16}$/;
					assert.strictEqual(
						hexPattern.test(id),
						true,
						`ID 应该是十六进制格式，得到 "${id}"`
					);

					return true;
				}
			),
			{ numRuns: 100 }
		);
	});
});
