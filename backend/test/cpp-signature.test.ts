import { describe, expect, it } from 'vitest';
import { generateCppHarness, parseProblemSignature } from '../src/services/judge.service';

describe('C++ harness generation from Problem.signature', () => {
  it('uses signature metadata for nested vector arguments, ignoring method names in comments', () => {
    const signature = parseProblemSignature(JSON.stringify({
      functionName: 'countComponents',
      cpp: {
        className: 'Solution',
        returnType: 'int',
        parameters: [
          { name: 'n', type: 'int' },
          { name: 'edges', type: 'vector<vector<int>>&' },
        ],
      },
    }));
    expect(signature).toBeDefined();

    const source = generateCppHarness(
      'class Solution { public: int countComponents(int n, std::vector<std::vector<int>>& edges) { return n; } };\n// twoSum is only a comment',
      [{ input: { n: 1, edges: [] }, expected: 1 }],
      signature!.cpp
    );

    expect(source).toContain('solution.countComponents(arg_0_0, arg_0_1)');
    expect(source).toContain('std::vector<std::vector<int>> arg_0_1 = {};');
    expect(source).not.toContain('solution.twoSum');
    expect(source).toContain('codearena::toJson');
  });

  it('generates a TreeNode input builder when requested by the signature', () => {
    const signature = parseProblemSignature(JSON.stringify({
      functionName: 'maxDepth',
      cpp: {
        className: 'Solution',
        returnType: 'int',
        parameters: [{ name: 'root', type: 'TreeNode*' }],
      },
    }));
    expect(signature).toBeDefined();

    const source = generateCppHarness(
      'class Solution { public: int maxDepth(TreeNode* root) { return root ? 1 : 0; } };',
      [{ input: { root: [4] }, expected: 1 }],
      signature!.cpp
    );

    expect(source).toContain('struct TreeNode');
    expect(source).toContain('codearena::buildTree({std::optional<int>{4}})');
    expect(source).toContain('solution.maxDepth(arg_0_0)');
  });
});
