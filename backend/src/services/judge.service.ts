import ts from 'typescript';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync, spawn } from 'child_process';

export interface TestCase {
  input: any;
  expected: any;
}

export interface TestResult {
  testIndex: number;
  passed: boolean;
  input: any;
  expected: any;
  actual?: any;
  error?: string;
  runtimeMs: number;
}

export interface JudgeVerdict {
  status: 'ACCEPTED' | 'WRONG_ANSWER' | 'TIME_LIMIT_EXCEEDED' | 'RUNTIME_ERROR';
  passedCount: number;
  totalCount: number;
  runtimeMs: number;
  results: TestResult[];
  message: string;
}

export interface ComparisonOptions {
  unorderedArrays?: boolean;
  floatTolerance?: number;
}

export interface CppParameterSignature {
  name: string;
  type: string;
}

export interface CppFunctionSignature {
  className: string;
  functionName: string;
  returnType: string;
  parameters: CppParameterSignature[];
}

export interface ProblemSignature {
  functionName: string;
  cpp: CppFunctionSignature;
}

const DEFAULT_FLOAT_TOLERANCE = 1e-6;

export function deepEqual(a: any, b: any, options: ComparisonOptions = {}): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (typeof a === 'number' && typeof b === 'number') {
    const tolerance = Number.isFinite(options.floatTolerance) && options.floatTolerance! >= 0
      ? options.floatTolerance!
      : DEFAULT_FLOAT_TOLERANCE;
    return Math.abs(a - b) <= tolerance;
  }
  if (a === null || b === null) return a === b;

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    if (!options.unorderedArrays) {
      return a.every((value, index) => deepEqual(value, b[index], options));
    }

    const matchedRight = Array.from({ length: b.length }, () => -1);
    const findMatch = (leftIndex: number, visited: boolean[]): boolean => {
      for (let rightIndex = 0; rightIndex < b.length; rightIndex += 1) {
        if (visited[rightIndex] || !deepEqual(a[leftIndex], b[rightIndex], options)) continue;
        visited[rightIndex] = true;
        if (matchedRight[rightIndex] === -1 || findMatch(matchedRight[rightIndex], visited)) {
          matchedRight[rightIndex] = leftIndex;
          return true;
        }
      }
      return false;
    };

    for (let leftIndex = 0; leftIndex < a.length; leftIndex += 1) {
      if (!findMatch(leftIndex, Array.from({ length: b.length }, () => false))) return false;
    }
    return true;
  }

  if (typeof a === 'object') {
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length || leftKeys.some((key) => !Object.prototype.hasOwnProperty.call(right, key))) {
      return false;
    }
    return leftKeys.every((key) => deepEqual(left[key], right[key], options));
  }

  return Object.is(a, b);
}

function normalizeCppType(type: string): string {
  return type.replace(/\bconst\b/g, '').replace(/\bstd::/g, '').replace(/[\s&]/g, '');
}

function isSupportedCppType(type: string, allowVoid = false): boolean {
  const normalized = normalizeCppType(type);
  if (allowVoid && normalized === 'void') return true;
  if (normalized === 'vector' || !normalized) return false;
  if (normalized.startsWith('vector<') && normalized.endsWith('>')) {
    return isSupportedCppType(normalized.slice(7, -1));
  }
  return new Set([
    'int', 'long', 'longlong', 'unsigned', 'unsignedint', 'unsignedlong', 'unsignedlonglong',
    'short', 'unsignedshort', 'float', 'double', 'bool', 'char', 'string', 'TreeNode*',
  ]).has(normalized);
}

function cppDeclarationType(type: string): string {
  const normalized = normalizeCppType(type);
  if (normalized.startsWith('vector<') && normalized.endsWith('>')) {
    return `std::vector<${cppDeclarationType(normalized.slice(7, -1))}>`;
  }
  const declarations: Record<string, string> = {
    longlong: 'long long',
    unsignedint: 'unsigned int',
    unsignedlong: 'unsigned long',
    unsignedlonglong: 'unsigned long long',
    unsignedshort: 'unsigned short',
    string: 'std::string',
  };
  return declarations[normalized] || normalized;
}

function isJsonSerializableCppType(type: string): boolean {
  const normalized = normalizeCppType(type);
  if (normalized === 'TreeNode*') return false;
  if (normalized.startsWith('vector<') && normalized.endsWith('>')) {
    return isJsonSerializableCppType(normalized.slice(7, -1));
  }
  return isSupportedCppType(normalized, true);
}

export function parseProblemSignature(serialized?: string): ProblemSignature | undefined {
  if (!serialized) return undefined;
  try {
    const parsed = JSON.parse(serialized);
    const cpp = parsed?.cpp;
    if (
      typeof parsed?.functionName !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(parsed.functionName) ||
      typeof cpp?.className !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(cpp.className) ||
      !isJsonSerializableCppType(cpp?.returnType) || !Array.isArray(cpp?.parameters)
    ) {
      return undefined;
    }

    const parameters: CppParameterSignature[] = [];
    for (const parameter of cpp.parameters) {
      if (
        typeof parameter?.name !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(parameter.name) ||
        typeof parameter?.type !== 'string' || !isSupportedCppType(parameter.type)
      ) {
        return undefined;
      }
      parameters.push({ name: parameter.name, type: parameter.type });
    }

    return {
      functionName: parsed.functionName,
      cpp: {
        className: cpp.className,
        functionName: parsed.functionName,
        returnType: cpp.returnType,
        parameters,
      },
    };
  } catch {
    return undefined;
  }
}

function cppStringLiteral(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
    .replace(/\0/g, '\\0');
  return `std::string("${escaped}")`;
}

function cppLiteral(value: any, type: string): string {
  const normalized = normalizeCppType(type);
  if (normalized === 'TreeNode*') {
    if (value === null) return 'nullptr';
    if (!Array.isArray(value)) throw new Error('TreeNode* test inputs must use a level-order JSON array.');
    const nodes = value.map((node) => {
      if (node === null) return 'std::nullopt';
      if (typeof node !== 'number' || !Number.isInteger(node)) {
        throw new Error('TreeNode values must be integers or null.');
      }
      return `std::optional<int>{${node}}`;
    });
    return `codearena::buildTree({${nodes.join(', ')}})`;
  }

  if (normalized.startsWith('vector<') && normalized.endsWith('>')) {
    const itemType = normalized.slice(7, -1);
    const items = itemType === 'char' && typeof value === 'string' ? Array.from(value) : value;
    if (!Array.isArray(items)) throw new Error(`${type} test input must be a JSON array.`);
    return `{${items.map((item) => cppLiteral(item, itemType)).join(', ')}}`;
  }

  if (normalized === 'string') {
    if (typeof value !== 'string') throw new Error('C++ string test inputs must be JSON strings.');
    return cppStringLiteral(value);
  }
  if (normalized === 'char') {
    if (typeof value !== 'string' || Array.from(value).length !== 1) {
      throw new Error('C++ char test inputs must be one-character strings.');
    }
    return `static_cast<char>(${value.codePointAt(0)})`;
  }
  if (normalized === 'bool') {
    if (typeof value !== 'boolean') throw new Error('C++ bool test inputs must be JSON booleans.');
    return value ? 'true' : 'false';
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`C++ ${type} test inputs must be finite JSON numbers.`);
  }
  if (!['float', 'double'].includes(normalized) && !Number.isInteger(value)) {
    throw new Error(`C++ ${type} test inputs must be integers.`);
  }
  return String(value);
}

const CPP_JSON_HELPERS = String.raw`
namespace codearena {
std::string jsonQuote(const std::string& value) {
  std::string output;
  output.push_back(static_cast<char>(34));
  for (unsigned char ch : value) {
    if (ch == 34 || ch == 92 || ch == 8 || ch == 12 || ch == 10 || ch == 13 || ch == 9) {
      output.push_back(static_cast<char>(92));
      if (ch == 34 || ch == 92) output.push_back(static_cast<char>(ch));
      else if (ch == 8) output.push_back('b');
      else if (ch == 12) output.push_back('f');
      else if (ch == 10) output.push_back('n');
      else if (ch == 13) output.push_back('r');
      else output.push_back('t');
    } else if (ch < 0x20) {
      output.push_back(static_cast<char>(92));
      output.push_back('u');
      std::ostringstream escaped;
      escaped << std::hex << std::setw(4) << std::setfill('0') << static_cast<int>(ch);
      output += escaped.str();
    } else {
      output.push_back(static_cast<char>(ch));
    }
  }
  output.push_back(static_cast<char>(34));
  return output;
}
inline std::string toJson(bool value) { return value ? "true" : "false"; }
inline std::string toJson(char value) { return jsonQuote(std::string(1, value)); }
inline std::string toJson(const std::string& value) { return jsonQuote(value); }
inline std::string toJson(const char* value) { return jsonQuote(value ? std::string(value) : std::string()); }
template <typename T, typename std::enable_if<std::is_integral<T>::value && !std::is_same<T, bool>::value && !std::is_same<T, char>::value, int>::type = 0>
std::string toJson(T value) { return std::to_string(value); }
template <typename T, typename std::enable_if<std::is_floating_point<T>::value, int>::type = 0>
std::string toJson(T value) {
  if (!std::isfinite(value)) return "null";
  std::ostringstream out;
  out << std::setprecision(17) << value;
  return out.str();
}
template <typename T>
std::string toJson(const std::vector<T>& values) {
  std::string output = "[";
  for (size_t index = 0; index < values.size(); ++index) {
    if (index) output += ",";
    output += toJson(values[index]);
  }
  return output + "]";
}
}
`;

const CPP_TREE_NODE_TYPE = String.raw`
struct TreeNode {
  int val;
  TreeNode* left;
  TreeNode* right;
  explicit TreeNode(int value) : val(value), left(nullptr), right(nullptr) {}
};
`;

const CPP_TREE_BUILDER = String.raw`
namespace codearena {
TreeNode* buildTree(std::initializer_list<std::optional<int>> values) {
  if (values.size() == 0) return nullptr;
  auto value = values.begin();
  if (!value->has_value()) return nullptr;
  TreeNode* root = new TreeNode(**value++);
  std::queue<TreeNode*> pending;
  pending.push(root);
  while (!pending.empty() && value != values.end()) {
    TreeNode* current = pending.front();
    pending.pop();
    if (value != values.end()) {
      if (value->has_value()) { current->left = new TreeNode(**value); pending.push(current->left); }
      ++value;
    }
    if (value != values.end()) {
      if (value->has_value()) { current->right = new TreeNode(**value); pending.push(current->right); }
      ++value;
    }
  }
  return root;
}
}
`;

// ==========================================
// JAVASCRIPT / TYPESCRIPT EVALUATOR
// ==========================================
const JS_RUN_TIMEOUT_MS = 1500;

const JS_RUNNER_HARNESS = String.raw`
const fs = require('node:fs');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const marker = input.marker;

function emit(payload) {
  try {
    process.stdout.write(marker + JSON.stringify(payload) + '\n');
  } catch (error) {
    process.stdout.write(marker + JSON.stringify({ error: String(error) }) + '\n');
    process.exitCode = 1;
  }
}

try {
  const moduleObject = { exports: {} };
  const candidate = new Function('exports', 'module',
    input.code + '\n; return (typeof ' + input.functionName + ' === "function") ? ' +
    input.functionName + ' : (module.exports && module.exports[' +
    JSON.stringify(input.functionName) + ']);'
  )(moduleObject.exports, moduleObject);

  if (typeof candidate !== 'function') {
    throw new Error('Could not find function "' + input.functionName + '" in submitted code.');
  }

  const started = process.hrtime.bigint();
  const actual = candidate(...input.args);
  const runtimeMs = Number(process.hrtime.bigint() - started) / 1_000_000;
  emit({ actual, runtimeMs });
} catch (error) {
  emit({ error: error && error.stack ? error.stack : String(error) });
  process.exitCode = 1;
}
`;

function getFunctionName(code: string, suppliedName?: string): string | undefined {
  if (suppliedName) {
    return /^[A-Za-z_$][\w$]*$/.test(suppliedName) ? suppliedName : undefined;
  }

  const functionMatch = code.match(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/);
  const constMatch = code.match(
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/
  );
  return functionMatch?.[1] || constMatch?.[1];
}

function transpileTypeScript(code: string): { code?: string; error?: string } {
  const output = ts.transpileModule(code, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
      strict: false,
    },
    reportDiagnostics: true,
  });
  const errors = (output.diagnostics || []).filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error);

  if (errors.length > 0) {
    return {
      error: errors
        .map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
        .join('\n'),
    };
  }

  return { code: output.outputText };
}

function jsErrorVerdict(testCases: TestCase[], message: string): JudgeVerdict {
  return {
    status: 'RUNTIME_ERROR',
    passedCount: 0,
    totalCount: testCases.length,
    runtimeMs: 0,
    results: testCases.length > 0
      ? [{
          testIndex: 1,
          passed: false,
          input: testCases[0].input,
          expected: testCases[0].expected,
          error: message,
          runtimeMs: 0,
        }]
      : [],
    message,
  };
}

async function evaluateJsSubmission(
  code: string,
  testCases: TestCase[],
  functionName?: string,
  language: string = 'javascript',
  comparisonOptions: ComparisonOptions = {}
): Promise<JudgeVerdict> {
  if (testCases.length === 0) {
    return jsErrorVerdict(testCases, 'No test cases were provided; JavaScript code was not accepted.');
  }

  const fnName = getFunctionName(code, functionName);
  if (!fnName) {
    return jsErrorVerdict(testCases, 'Could not find a valid function declaration in submitted code.');
  }

  let executableCode = code;
  if (language === 'typescript' || language === 'ts') {
    const transpiled = transpileTypeScript(code);
    if (!transpiled.code) {
      return jsErrorVerdict(testCases, `TypeScript transpilation error: ${transpiled.error || 'Invalid TypeScript.'}`);
    }
    executableCode = transpiled.code;
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codearena_js_judge_'));
  const harnessFile = path.join(tempDir, 'runner.cjs');
  const marker = `CA_JS_RESULT_${Date.now()}_${Math.random().toString(36).slice(2)}:`;
  fs.writeFileSync(harnessFile, JS_RUNNER_HARNESS, 'utf8');

  const results: TestResult[] = [];
  let totalRuntime = 0;

  try {
    for (let index = 0; index < testCases.length; index++) {
      const testCase = testCases[index];
      const args = testCase.input !== null && typeof testCase.input === 'object' && !Array.isArray(testCase.input)
        ? Object.values(testCase.input)
        : Array.isArray(testCase.input)
          ? [testCase.input]
          : [testCase.input];
      const started = performance.now();
      const execution = await runChildProcess(
        process.execPath,
        [harnessFile],
        tempDir,
        JS_RUN_TIMEOUT_MS,
        JSON.stringify({ code: executableCode, functionName: fnName, args, marker })
      );
      const elapsed = Math.round((performance.now() - started) * 10) / 10;

      if (execution.timedOut) {
        const message = `Time Limit Exceeded (>${JS_RUN_TIMEOUT_MS}ms). JavaScript process was killed.`;
        results.push({
          testIndex: index + 1,
          passed: false,
          input: testCase.input,
          expected: testCase.expected,
          error: message,
          runtimeMs: elapsed,
        });
        const passedCount = results.filter((result) => result.passed).length;
        return {
          status: 'TIME_LIMIT_EXCEEDED',
          passedCount,
          totalCount: testCases.length,
          runtimeMs: Math.round((totalRuntime + elapsed) / results.length),
          results,
          message,
        };
      }

      if (execution.outputLimitExceeded) {
        const message = 'JavaScript process output exceeded the 2 MB limit.';
        results.push({
          testIndex: index + 1,
          passed: false,
          input: testCase.input,
          expected: testCase.expected,
          error: message,
          runtimeMs: elapsed,
        });
        return {
          status: 'RUNTIME_ERROR',
          passedCount: results.filter((result) => result.passed).length,
          totalCount: testCases.length,
          runtimeMs: Math.round((totalRuntime + elapsed) / results.length),
          results,
          message,
        };
      }

      if (execution.spawnError) {
        return jsErrorVerdict(testCases, `Could not start JavaScript runner: ${execution.spawnError}`);
      }

      const resultLine = execution.stdout
        .split(/\r?\n/)
        .find((line) => line.startsWith(marker));
      if (!resultLine) {
        const detail = execution.stderr.trim() || `JavaScript process exited with code ${execution.code} without a result.`;
        results.push({
          testIndex: index + 1,
          passed: false,
          input: testCase.input,
          expected: testCase.expected,
          error: detail,
          runtimeMs: elapsed,
        });
        return {
          status: 'RUNTIME_ERROR',
          passedCount: results.filter((result) => result.passed).length,
          totalCount: testCases.length,
          runtimeMs: Math.round((totalRuntime + elapsed) / results.length),
          results,
          message: `Runtime Error: ${detail}`,
        };
      }

      let payload: { actual?: any; runtimeMs?: number; error?: string };
      try {
        payload = JSON.parse(resultLine.slice(marker.length));
      } catch {
        return jsErrorVerdict(testCases, 'JavaScript runner emitted invalid JSON output.');
      }

      if (payload.error || execution.code !== 0) {
        const detail = payload.error || execution.stderr.trim() || `Process exited with code ${execution.code}.`;
        results.push({
          testIndex: index + 1,
          passed: false,
          input: testCase.input,
          expected: testCase.expected,
          error: detail,
          runtimeMs: elapsed,
        });
        return {
          status: 'RUNTIME_ERROR',
          passedCount: results.filter((result) => result.passed).length,
          totalCount: testCases.length,
          runtimeMs: Math.round((totalRuntime + elapsed) / results.length),
          results,
          message: `Runtime Error: ${detail}`,
        };
      }

      const runtimeMs = Number.isFinite(payload.runtimeMs) ? Math.max(0, Number(payload.runtimeMs)) : elapsed;
      const passed = deepEqual(payload.actual, testCase.expected, comparisonOptions);
      totalRuntime += runtimeMs;
      results.push({
        testIndex: index + 1,
        passed,
        input: testCase.input,
        expected: testCase.expected,
        actual: payload.actual,
        runtimeMs: Math.round(runtimeMs * 10) / 10,
      });
    }

    const passedCount = results.filter((result) => result.passed).length;
    const accepted = passedCount === testCases.length;
    return {
      status: accepted ? 'ACCEPTED' : 'WRONG_ANSWER',
      passedCount,
      totalCount: testCases.length,
      runtimeMs: Math.max(1, Math.round(totalRuntime / Math.max(results.length, 1))),
      results,
      message: accepted
        ? 'All test cases passed!'
        : `Failed on test case ${results.findIndex((result) => !result.passed) + 1} of ${testCases.length}.`,
    };
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Best effort cleanup; production uses the process timeout to bound each run.
    }
  }
}

// ==========================================
// C++ EVALUATOR (GCC / Clang)
// ==========================================
function cppArgumentsForInput(input: any, parameters: CppParameterSignature[]): any[] {
  if (Array.isArray(input)) {
    if (input.length !== parameters.length) {
      throw new Error(`Expected ${parameters.length} C++ arguments but received ${input.length}.`);
    }
    return input;
  }
  if (input !== null && typeof input === 'object') {
    return parameters.map((parameter) => {
      if (!Object.prototype.hasOwnProperty.call(input, parameter.name)) {
        throw new Error(`C++ test input is missing parameter "${parameter.name}".`);
      }
      return input[parameter.name];
    });
  }
  if (parameters.length === 1) return [input];
  if (parameters.length === 0 && input === undefined) return [];
  throw new Error(`C++ test input must provide ${parameters.length} arguments.`);
}

export function generateCppHarness(
  code: string,
  testCases: TestCase[],
  signature: CppFunctionSignature
): string {
    const testHarnessCalls = testCases.map((testCase, index) => {
      const values = cppArgumentsForInput(testCase.input, signature.parameters);
      const declarations = values.map((value, argumentIndex) => {
        const parameter = signature.parameters[argumentIndex];
        return `${cppDeclarationType(parameter.type)} arg_${index}_${argumentIndex} = ${cppLiteral(value, parameter.type)};`;
      }).join('\n');
      const argumentList = signature.parameters.map((_, argumentIndex) => `arg_${index}_${argumentIndex}`).join(', ');
      const invocation = `solution.${signature.functionName}(${argumentList})`;
      const call = normalizeCppType(signature.returnType) === 'void'
        ? `${invocation};\n        std::string actualJson = "null";`
        : `auto actual_${index} = ${invocation};\n        std::string actualJson = codearena::toJson(actual_${index});`;

      return `
      {
        ${declarations}
        auto started = std::chrono::high_resolution_clock::now();
        ${call}
        auto finished = std::chrono::high_resolution_clock::now();
        double elapsedMs = std::chrono::duration<double, std::milli>(finished - started).count();
        std::cout << "TEST_CASE_DELIM\\n{\\"testIndex\\": ${index + 1}, \\"actual\\": " << actualJson
                  << ", \\"runtimeMs\\": " << elapsedMs << "}\\n";
      }`;
    }).join('\n');

    const usesTreeNodes = signature.parameters.some((parameter) => normalizeCppType(parameter.type) === 'TreeNode*');
    const submissionDefinesTreeNode = /\b(?:struct|class)\s+TreeNode\b/.test(code);
    const treeNodeType = usesTreeNodes && !submissionDefinesTreeNode ? CPP_TREE_NODE_TYPE : '';
    const treeBuilder = usesTreeNodes ? CPP_TREE_BUILDER : '';
    const fullProgram = `
#include <algorithm>
#include <chrono>
#include <cmath>
#include <iomanip>
#include <initializer_list>
#include <iostream>
#include <optional>
#include <queue>
#include <sstream>
#include <string>
#include <type_traits>
#include <vector>

${treeNodeType}
${code}
${treeBuilder}
${CPP_JSON_HELPERS}
int main() {
  ${signature.className} solution;
  ${testHarnessCalls}
  return 0;
}
`;

    return fullProgram;
}

async function evaluateCppSubmission(
  code: string,
  testCases: TestCase[],
  signature: CppFunctionSignature | undefined,
  comparisonOptions: ComparisonOptions = {}
): Promise<JudgeVerdict> {
  const totalCount = testCases.length;
  if (totalCount === 0) {
    return {
      status: 'ACCEPTED',
      passedCount: 0,
      totalCount: 0,
      runtimeMs: 1,
      results: [],
      message: 'No test cases specified.',
    };
  }
  if (!signature) {
    return runnerErrorVerdict(testCases, 'C++ execution requires a valid Problem.signature.');
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codearena_cpp_judge_'));
  const srcFile = path.join(tempDir, 'runner.cpp');

  try {
    const fullProgram = generateCppHarness(code, testCases, signature);
    fs.writeFileSync(srcFile, fullProgram, 'utf8');
    fs.chmodSync(srcFile, 0o444);

    const runRes = await runDockerContainer('cpp', tempDir, '/usr/local/bin/codearena-cpp');
    if (runRes.configurationError) {
      return runnerErrorVerdict(testCases, runRes.configurationError);
    }
    if (runRes.timedOut || runRes.code === 124 || runRes.code === 137) {
      return timeoutVerdict(testCases, 'Time Limit Exceeded. C++ container execution was terminated.', DOCKER_EXTERNAL_TIMEOUT_MS);
    }
    if (runRes.code !== 0) {
      const detail = `${runRes.stderr.trim()} ${runRes.stdout.trim()}`.trim() || `Container exited with code ${runRes.code}.`;
      const message = /\b(error|fatal error|undefined reference)\b/i.test(detail)
        ? `Compilation Error: ${detail.slice(0, 5000)}`
        : `C++ execution failed: ${detail.slice(0, 5000)}`;
      return runnerErrorVerdict(testCases, message);
    }

    const parts = runRes.stdout.split('TEST_CASE_DELIM\n').filter((part) => part.trim());
    if (parts.length !== testCases.length) {
      return runnerErrorVerdict(testCases, `C++ runner returned ${parts.length} result(s) for ${testCases.length} test case(s).`);
    }

    const results: TestResult[] = [];
    let totalRuntime = 0;
    let verdictStatus: JudgeVerdict['status'] = 'ACCEPTED';

    for (let index = 0; index < testCases.length; index += 1) {
      const testCase = testCases[index];
      let parsed: { actual: any; runtimeMs: number };
      try {
        parsed = JSON.parse(parts[index].trim());
      } catch {
        return runnerErrorVerdict(testCases, `C++ runner returned invalid JSON for test ${index + 1}.`);
      }
      const actual = parsed.actual;
      const runtimeMs = Number.isFinite(parsed.runtimeMs) ? Math.max(0, Math.round(parsed.runtimeMs * 100) / 100) : 0;
      totalRuntime += runtimeMs;
      const passed = deepEqual(actual, testCase.expected, comparisonOptions);
      if (!passed && verdictStatus === 'ACCEPTED') verdictStatus = 'WRONG_ANSWER';
      results.push({
        testIndex: index + 1,
        passed,
        input: testCase.input,
        expected: testCase.expected,
        actual,
        runtimeMs,
      });
    }

    const passedCount = results.filter((result) => result.passed).length;
    const accepted = passedCount === totalCount;
    return {
      status: accepted ? 'ACCEPTED' : verdictStatus,
      passedCount,
      totalCount,
      runtimeMs: Math.max(1, Math.round(totalRuntime / Math.max(results.length, 1))),
      results,
      message: accepted
        ? 'All test cases passed!'
        : `Failed on test case ${results.findIndex((result) => !result.passed) + 1} of ${totalCount}.`,
    };
  } catch (error: any) {
    return runnerErrorVerdict(testCases, error?.message || 'C++ container execution failed.');
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Best effort temp-directory cleanup.
    }
  }
}

// ==========================================
// PYTHON EVALUATOR
// ==========================================
const PYTHON_RUNNER_HARNESS = String.raw`
import ast
import json
import time

with open('/work/test_cases.json', 'r', encoding='utf-8') as test_file:
    test_cases = json.load(test_file)
with open('/work/submission.py', 'r', encoding='utf-8') as submission_file:
    source = submission_file.read()
with open('/work/runner_config.json', 'r', encoding='utf-8') as config_file:
    runner_config = json.load(config_file)
requested_function_name = runner_config.get('functionName')

tree = ast.parse(source, filename='/work/submission.py')
function_names = [node.name for node in tree.body if isinstance(node, ast.FunctionDef)]
entrypoint_name = requested_function_name if requested_function_name in function_names else (
    function_names[0] if requested_function_name is None and function_names else None
)
namespace = {'__name__': '__codearena_submission__'}
exec(compile(tree, '/work/submission.py', 'exec'), namespace)
entrypoint = namespace.get(entrypoint_name) if entrypoint_name else None

if not callable(entrypoint):
    missing_name = f' named "{requested_function_name}"' if requested_function_name else ''
    results = [{
        'testIndex': 1,
        'error': f'Could not find a callable top-level Python method{missing_name} in submitted code.',
        'runtimeMs': 0,
    }]
else:
    results = []
    for index, test_case in enumerate(test_cases):
        test_input = test_case.get('input')
        started = time.perf_counter()
        try:
            if isinstance(test_input, dict):
                actual = entrypoint(**test_input)
            elif isinstance(test_input, list):
                actual = entrypoint(*test_input)
            else:
                actual = entrypoint(test_input)
            elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
            json.dumps(actual, allow_nan=False)
            results.append({
                'testIndex': index + 1,
                'actual': actual,
                'runtimeMs': elapsed_ms,
            })
        except Exception as error:
            elapsed_ms = round((time.perf_counter() - started) * 1000, 2)
            results.append({
                'testIndex': index + 1,
                'error': str(error),
                'runtimeMs': elapsed_ms,
            })

print('PY_RESULTS_START')
print(json.dumps(results, separators=(',', ':'), allow_nan=False))
print('PY_RESULTS_END')
`;

async function evaluatePythonSubmission(
  code: string,
  testCases: TestCase[],
  functionName?: string,
  comparisonOptions: ComparisonOptions = {}
): Promise<JudgeVerdict> {
  const totalCount = testCases.length;
  if (totalCount === 0) {
    return {
      status: 'ACCEPTED',
      passedCount: 0,
      totalCount: 0,
      runtimeMs: 1,
      results: [],
      message: 'No test cases specified.',
    };
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codearena_py_judge_'));
  const runnerFile = path.join(tempDir, 'runner.py');
  const sourceFile = path.join(tempDir, 'submission.py');
  const testCasesFile = path.join(tempDir, 'test_cases.json');
  const runnerConfigFile = path.join(tempDir, 'runner_config.json');

  try {
    fs.writeFileSync(runnerFile, PYTHON_RUNNER_HARNESS, 'utf8');
    fs.writeFileSync(sourceFile, code, 'utf8');
    fs.writeFileSync(testCasesFile, JSON.stringify(testCases), 'utf8');
    fs.writeFileSync(runnerConfigFile, JSON.stringify({ functionName: functionName ?? null }), 'utf8');
    fs.chmodSync(runnerFile, 0o444);
    fs.chmodSync(sourceFile, 0o444);
    fs.chmodSync(testCasesFile, 0o444);
    fs.chmodSync(runnerConfigFile, 0o444);

    const runRes = await runDockerContainer('python', tempDir, '/usr/local/bin/codearena-python');
    if (runRes.configurationError) {
      return runnerErrorVerdict(testCases, runRes.configurationError);
    }
    if (runRes.timedOut || runRes.code === 124 || runRes.code === 137) {
      return timeoutVerdict(testCases, 'Time Limit Exceeded. Python container execution was terminated.', DOCKER_EXTERNAL_TIMEOUT_MS);
    }
    if (runRes.code !== 0) {
      const detail = runRes.stderr.trim() || runRes.stdout.trim() || `Container exited with code ${runRes.code}.`;
      return runnerErrorVerdict(testCases, `Python execution failed: ${detail.slice(0, 5000)}`);
    }

    const resultMatch = runRes.stdout.match(/PY_RESULTS_START\n([\s\S]*?)\nPY_RESULTS_END/);
    if (!resultMatch) {
      throw new Error(runRes.stdout || 'Failed to capture Python runner output.');
    }

    const pyResults: Array<{ testIndex: number; actual?: any; error?: string; runtimeMs: number }> =
      JSON.parse(resultMatch[1]);
    if (!Array.isArray(pyResults) || pyResults.length === 0) {
      return runnerErrorVerdict(testCases, 'Python runner returned no test results or could not find a callable method.');
    }

    const results: TestResult[] = [];
    let verdictStatus: JudgeVerdict['status'] = 'ACCEPTED';
    let totalRuntime = 0;

    for (let index = 0; index < testCases.length; index += 1) {
      const testCase = testCases[index];
      const pythonResult = pyResults[index];
      const runtimeMs = Number.isFinite(pythonResult?.runtimeMs) ? Math.max(0, pythonResult.runtimeMs) : 0;
      totalRuntime += runtimeMs;

      if (pythonResult?.error) {
        verdictStatus = 'RUNTIME_ERROR';
        results.push({
          testIndex: index + 1,
          passed: false,
          input: testCase.input,
          expected: testCase.expected,
          error: pythonResult.error,
          runtimeMs,
        });
        break;
      }

      const passed = deepEqual(pythonResult?.actual, testCase.expected, comparisonOptions);
      if (!passed && verdictStatus === 'ACCEPTED') verdictStatus = 'WRONG_ANSWER';
      results.push({
        testIndex: index + 1,
        passed,
        input: testCase.input,
        expected: testCase.expected,
        actual: pythonResult?.actual,
        runtimeMs,
      });
    }

    const passedCount = results.filter((result) => result.passed).length;
    const averageRuntime = Math.max(1, Math.round(totalRuntime / Math.max(results.length, 1)));
    const message = verdictStatus === 'ACCEPTED'
      ? 'All test cases passed!'
      : verdictStatus === 'WRONG_ANSWER'
        ? `Failed on test case ${results.findIndex((result) => !result.passed) + 1} of ${totalCount}.`
        : `Runtime Error: ${results.find((result) => result.error)?.error || 'Python execution failed.'}`;

    return {
      status: verdictStatus,
      passedCount,
      totalCount,
      runtimeMs: averageRuntime,
      results,
      message,
    };
  } catch (error: any) {
    return runnerErrorVerdict(testCases, error?.message || 'Python container execution failed.');
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // Best effort temp-directory cleanup.
    }
  }
}

// ==========================================
// JAVA EVALUATOR
// ==========================================
const JAVA_RUN_TIMEOUT_MS = 3000;
const PROCESS_OUTPUT_LIMIT = 2 * 1024 * 1024;

interface ChildProcessResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  outputLimitExceeded: boolean;
  spawnError?: string;
}

function runChildProcess(
  command: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
  stdinData?: string,
  onTimeout?: () => void
): Promise<ChildProcessResult> {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let outputLimitExceeded = false;
    let spawnError: string | undefined;
    let settled = false;

    const child = spawn(command, args, {
      cwd,
      shell: false,
      detached: process.platform !== 'win32',
      stdio: [stdinData === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const terminate = () => {
      if (child.exitCode !== null || child.killed) return;
      if (child.pid && process.platform !== 'win32') {
        try {
          process.kill(-child.pid, 'SIGKILL');
          return;
        } catch {
          // Fall back to killing the direct child if its process group is unavailable.
        }
      }
      child.kill('SIGKILL');
    };

    const timer = setTimeout(() => {
      timedOut = true;
      try {
        onTimeout?.();
      } catch {
        // Continue terminating the direct process even if timeout cleanup fails.
      }
      terminate();
    }, timeoutMs);

    if (stdinData !== undefined && child.stdin) {
      child.stdin.on('error', () => undefined);
      child.stdin.end(stdinData);
    }

    const appendOutput = (current: string, chunk: Buffer): string => {
      const next = current + chunk.toString('utf8');
      if (next.length > PROCESS_OUTPUT_LIMIT) {
        outputLimitExceeded = true;
        terminate();
        return next.slice(0, PROCESS_OUTPUT_LIMIT);
      }
      return next;
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = appendOutput(stdout, chunk);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = appendOutput(stderr, chunk);
    });
    child.on('error', (error) => {
      spawnError = error.message;
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ code, stdout, stderr, timedOut, outputLimitExceeded, spawnError });
    });
  });
}

const DOCKER_IMAGES = {
  cpp: process.env.CODEARENA_CPP_IMAGE || 'codearena-cpp:latest',
  python: process.env.CODEARENA_PYTHON_IMAGE || 'codearena-python:latest',
  java: process.env.CODEARENA_JAVA_IMAGE || 'codearena-java:latest',
} as const;

const DOCKER_EXTERNAL_TIMEOUT_MS = 20_000;

function buildDockerCommand(
  image: string,
  sourceDirectory: string,
  cidFile: string,
  containerCommand: string,
  containerArgs: string[] = []
): string[] {
  return [
    'run',
    '--rm',
    '--pull=never',
    '--network', 'none',
    '--memory', '256m',
    '--cpus', '0.5',
    '--pids-limit', '64',
    '--read-only',
    '--tmpfs', '/tmp:size=64m,mode=1777',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    '--user', '65534:65534',
    '--cidfile', cidFile,
    '--mount', `type=bind,source=${sourceDirectory},target=/work,readonly`,
    image,
    containerCommand,
    ...containerArgs,
  ];
}

function killDockerContainer(cidFile: string): void {
  try {
    const containerId = fs.readFileSync(cidFile, 'utf8').trim();
    if (/^[a-f0-9]{12,64}$/i.test(containerId)) {
      execFileSync('docker', ['kill', containerId], {
        stdio: 'ignore',
        timeout: 2_000,
        windowsHide: true,
      });
    }
  } catch {
    // The container may not have been created or may already have exited.
  }
}

async function runDockerContainer(
  language: keyof typeof DOCKER_IMAGES,
  sourceDirectory: string,
  containerCommand: string,
  containerArgs: string[] = []
): Promise<ChildProcessResult & { configurationError?: string }> {
  const cidFile = path.join(sourceDirectory, 'container.cid');
  try {
    if (fs.existsSync(cidFile)) fs.unlinkSync(cidFile);
    fs.chmodSync(sourceDirectory, 0o755);
  } catch (error: any) {
    return {
      code: null,
      stdout: '',
      stderr: '',
      timedOut: false,
      outputLimitExceeded: false,
      configurationError: `Code execution is not configured: could not prepare the read-only source mount (${error?.message || 'unknown error'}).`,
    };
  }

  const result = await runChildProcess(
    'docker',
    buildDockerCommand(DOCKER_IMAGES[language], sourceDirectory, cidFile, containerCommand, containerArgs),
    sourceDirectory,
    DOCKER_EXTERNAL_TIMEOUT_MS,
    undefined,
    () => killDockerContainer(cidFile)
  );

  const dockerUnavailable = result.spawnError || result.code === 125 ||
    /cannot connect to the docker daemon|error during connect|no such image|manifest unknown|pull access denied|docker daemon/i.test(result.stderr);
  if (dockerUnavailable) {
    const detail = result.spawnError || result.stderr.trim() || `Required image ${DOCKER_IMAGES[language]} is not available.`;
    return {
      ...result,
      configurationError: `Code execution is not configured: ${detail}`,
    };
  }

  return result;
}

function runnerErrorVerdict(testCases: TestCase[], message: string): JudgeVerdict {
  return {
    status: 'RUNTIME_ERROR',
    passedCount: 0,
    totalCount: testCases.length,
    runtimeMs: 0,
    results: testCases.length > 0
      ? [{
          testIndex: 1,
          passed: false,
          input: testCases[0].input,
          expected: testCases[0].expected,
          error: message,
          runtimeMs: 0,
        }]
      : [],
    message,
  };
}

function timeoutVerdict(testCases: TestCase[], message: string, runtimeMs: number): JudgeVerdict {
  return {
    status: 'TIME_LIMIT_EXCEEDED',
    passedCount: 0,
    totalCount: testCases.length,
    runtimeMs,
    results: testCases.length > 0
      ? [{
          testIndex: 1,
          passed: false,
          input: testCases[0].input,
          expected: testCases[0].expected,
          error: message,
          runtimeMs,
        }]
      : [],
    message,
  };
}

interface JavaParameter {
  name: string;
  type: string;
}

interface JavaMethod {
  name: string;
  returnType: string;
  parameters: JavaParameter[];
}

function splitJavaParameters(value: string): string[] {
  const parts: string[] = [];
  let start = 0;
  let angleDepth = 0;
  let bracketDepth = 0;

  for (let index = 0; index < value.length; index++) {
    const char = value[index];
    if (char === '<') angleDepth++;
    else if (char === '>') angleDepth = Math.max(0, angleDepth - 1);
    else if (char === '[') bracketDepth++;
    else if (char === ']') bracketDepth = Math.max(0, bracketDepth - 1);
    else if (char === ',' && angleDepth === 0 && bracketDepth === 0) {
      parts.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }

  if (value.slice(start).trim()) parts.push(value.slice(start).trim());
  return parts;
}

function parseJavaMethodParameters(parameters: string): JavaParameter[] {
  if (!parameters.trim()) return [];

  return splitJavaParameters(parameters).map((parameter, index) => {
    const normalized = parameter
      .replace(/@[\w.]+(?:\([^)]*\))?\s*/g, '')
      .replace(/\bfinal\s+/g, '')
      .replace(/\.\.\./g, '[]')
      .trim();
    const match = normalized.match(/^(.*?)\s+([A-Za-z_$][\w$]*)(\s*\[\s*\])?$/);

    if (!match) {
      return { name: `arg${index}`, type: normalized || 'Object' };
    }

    return {
      name: match[2],
      type: `${match[1].trim()}${(match[3] || '').replace(/\s/g, '')}`,
    };
  });
}

function findJavaMethods(code: string): JavaMethod[] {
  const source = code.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, ' ');
  const pattern = /\b(?:(?:public|protected|private)\s+)?(?:(?:static|final|synchronized|native|abstract)\s+)*([\w.$<>?,[\]]+)\s+([A-Za-z_$][\w$]*)\s*\(([^()]*)\)\s*(?:throws\s+[\w.$,\s]+)?\s*\{/g;
  const methods: JavaMethod[] = [];
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(source)) !== null) {
    methods.push({
      returnType: match[1],
      name: match[2],
      parameters: parseJavaMethodParameters(match[3]),
    });
  }

  return methods;
}

function javaStringLiteral(value: string): string {
  let escaped = '"';
  for (const char of value) {
    const code = char.charCodeAt(0);
    if (char === '"') escaped += '\\"';
    else if (char === '\\') escaped += '\\\\';
    else if (char === '\n') escaped += '\\n';
    else if (char === '\r') escaped += '\\r';
    else if (char === '\t') escaped += '\\t';
    else if (char === '\b') escaped += '\\b';
    else if (char === '\f') escaped += '\\f';
    else if (code < 32) escaped += `\\${code.toString(8).padStart(3, '0')}`;
    else escaped += char;
  }
  return `${escaped}"`;
}

function javaLiteral(value: any, rawType: string): string {
  const type = rawType.replace(/^java\.lang\./, '').replace(/^java\.util\./, '').trim();

  if (value === null || value === undefined) return 'null';

  if (type.endsWith('[]')) {
    if (!Array.isArray(value)) return 'null';
    const elementType = type.slice(0, -2).trim();
    return `new ${elementType}[]{${value.map((item) => javaLiteral(item, elementType)).join(', ')}}`;
  }

  const listMatch = type.match(/^(?:List|Collection|Iterable|ArrayList)<(.+)>$/);
  if (listMatch) {
    const itemType = listMatch[1].trim();
    const items = Array.isArray(value) ? value : [];
    const typedItems = items.map((item) => javaLiteral(item, itemType)).join(', ');
    return `new java.util.ArrayList<>(java.util.Arrays.<${itemType}>asList(${typedItems}))`;
  }

  const mapMatch = type.match(/^(?:Map|HashMap)<(.+),\s*(.+)>$/);
  if (mapMatch && typeof value === 'object' && !Array.isArray(value)) {
    const keyType = mapMatch[1].trim();
    const valueType = mapMatch[2].trim();
    const entries = Object.entries(value)
      .map(([key, item]) => `map.put(${javaLiteral(key, keyType)}, ${javaLiteral(item, valueType)});`)
      .join(' ');
    return `new java.util.HashMap<${keyType}, ${valueType}>() {{ ${entries} }}`;
  }

  if (Array.isArray(value)) {
    return `new Object[]{${value.map((item) => javaLiteral(item, 'Object')).join(', ')}}`;
  }
  if (typeof value === 'string') {
    if (type === 'char' || type === 'Character') {
      const escaped = value
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/\n/g, '\\n')
        .replace(/\r/g, '\\r');
      return `'${escaped[0] || '\\0'}'`;
    }
    return javaStringLiteral(value);
  }
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'number') {
    if (type === 'long' || type === 'Long') return `${value}L`;
    if (type === 'float' || type === 'Float') return `${value}f`;
    return String(value);
  }

  return 'null';
}

function javaArguments(input: any, parameters: JavaParameter[]): any[] {
  if (input !== null && typeof input === 'object' && !Array.isArray(input)) {
    if (parameters.length === 1 && /^(?:Map|HashMap)</.test(parameters[0].type)) {
      return [input];
    }

    if (parameters.length > 0 && parameters.every((parameter) =>
      Object.prototype.hasOwnProperty.call(input, parameter.name)
    )) {
      return parameters.map((parameter) => input[parameter.name]);
    }

    return Object.values(input);
  }

  if (Array.isArray(input) && parameters.length !== 1) return input;
  return [input];
}

function javaErrorVerdict(
  testCases: TestCase[],
  status: JudgeVerdict['status'],
  message: string,
  runtimeMs = 0
): JudgeVerdict {
  return {
    status,
    passedCount: 0,
    totalCount: testCases.length,
    runtimeMs,
    results: testCases.length > 0
      ? [{
          testIndex: 1,
          passed: false,
          input: testCases[0].input,
          expected: testCases[0].expected,
          error: message,
          runtimeMs,
        }]
      : [],
    message,
  };
}

export class JavaRunner {
  async run(
    code: string,
    testCases: TestCase[],
    requestedMethodName?: string,
    comparisonOptions: ComparisonOptions = {}
  ): Promise<JudgeVerdict> {
    if (testCases.length === 0) {
      return javaErrorVerdict(testCases, 'RUNTIME_ERROR', 'No test cases were provided; Java code was not accepted.');
    }

    if (!/\bclass\s+Solution\b/.test(code)) {
      return javaErrorVerdict(testCases, 'RUNTIME_ERROR', 'Java submission must define class Solution.');
    }

    if (/^\s*package\s+/m.test(code)) {
      return javaErrorVerdict(testCases, 'RUNTIME_ERROR', 'Java package declarations are not supported by this runner.');
    }

    const methods = findJavaMethods(code).filter((method) => method.name !== 'main');
    const sourceMethod = requestedMethodName
      ? methods.find((method) => method.name === requestedMethodName) || methods[0]
      : methods[0];
    const methodName = requestedMethodName || sourceMethod?.name;

    if (!methodName || !sourceMethod) {
      return javaErrorVerdict(testCases, 'RUNTIME_ERROR', 'Could not find a Java solution method in class Solution.');
    }

    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'java_judge_'));
    const solutionFile = path.join(tempDir, 'Solution.java');
    const runnerFile = path.join(tempDir, 'JavaRunner.java');
    const nonce = `CA_RESULT_${Date.now()}_${Math.random().toString(36).slice(2)}`;

    try {
      fs.writeFileSync(solutionFile, code, 'utf8');

      const invocations = testCases.map((testCase, index) => {
        const values = javaArguments(testCase.input, sourceMethod.parameters);
        const args = values.map((value, argIndex) => {
          const parameterType = sourceMethod.parameters[argIndex]?.type || 'Object';
          return javaLiteral(value, parameterType);
        }).join(', ');

        return `
          try {
            long started_${index} = System.nanoTime();
            Object actual_${index} = solution.${methodName}(${args});
            double elapsed_${index} = (System.nanoTime() - started_${index}) / 1_000_000.0;
            System.out.println("${nonce}|${index + 1}|" + elapsed_${index} + "|" + toJson(actual_${index}));
          } catch (Throwable error_${index}) {
            String detail_${index} = java.util.Base64.getEncoder().encodeToString(
              String.valueOf(error_${index}).getBytes(java.nio.charset.StandardCharsets.UTF_8));
            System.out.println("${nonce}|ERROR|${index + 1}|" + detail_${index});
            System.exit(2);
          }
        `;
      }).join('\n');

      const runnerSource = String.raw`
        import java.lang.reflect.Array;
        import java.util.*;

        public class JavaRunner {
          private static String quote(String value) {
            StringBuilder out = new StringBuilder("\"");
            for (int i = 0; i < value.length(); i++) {
              char ch = value.charAt(i);
              switch (ch) {
                case '\\': out.append("\\\\"); break;
                case '"': out.append("\\\""); break;
                case '\n': out.append("\\n"); break;
                case '\r': out.append("\\r"); break;
                case '\t': out.append("\\t"); break;
                case '\b': out.append("\\b"); break;
                case '\f': out.append("\\f"); break;
                default:
                  if (ch < 32) out.append(String.format("\\u%04x", (int) ch));
                  else out.append(ch);
              }
            }
            return out.append('"').toString();
          }

          private static String toJson(Object value) {
            if (value == null) return "null";
            if (value instanceof String || value instanceof Character) return quote(String.valueOf(value));
            if (value instanceof Number || value instanceof Boolean) return String.valueOf(value);
            if (value instanceof Map<?, ?>) {
              StringBuilder out = new StringBuilder("{");
              boolean first = true;
              for (Map.Entry<?, ?> entry : ((Map<?, ?>) value).entrySet()) {
                if (!first) out.append(',');
                first = false;
                out.append(quote(String.valueOf(entry.getKey()))).append(':').append(toJson(entry.getValue()));
              }
              return out.append('}').toString();
            }
            if (value instanceof Iterable<?>) {
              StringBuilder out = new StringBuilder("[");
              boolean first = true;
              for (Object item : (Iterable<?>) value) {
                if (!first) out.append(',');
                first = false;
                out.append(toJson(item));
              }
              return out.append(']').toString();
            }
            if (value.getClass().isArray()) {
              StringBuilder out = new StringBuilder("[");
              for (int i = 0; i < Array.getLength(value); i++) {
                if (i > 0) out.append(',');
                out.append(toJson(Array.get(value, i)));
              }
              return out.append(']').toString();
            }
            return quote(String.valueOf(value));
          }

          public static void main(String[] args) {
            Solution solution = new Solution();
            ${invocations}
          }
        }
      `;

      fs.writeFileSync(runnerFile, runnerSource, 'utf8');
      fs.chmodSync(tempDir, 0o755);
      fs.chmodSync(solutionFile, 0o444);
      fs.chmodSync(runnerFile, 0o444);

      const execution = await runDockerContainer('java', tempDir, '/usr/local/bin/codearena-java');
      if (execution.configurationError) {
        return javaErrorVerdict(testCases, 'RUNTIME_ERROR', execution.configurationError);
      }
      if (execution.timedOut) {
        return javaErrorVerdict(
          testCases,
          'TIME_LIMIT_EXCEEDED',
          'Java container exceeded the external timeout and was killed.',
          DOCKER_EXTERNAL_TIMEOUT_MS
        );
      }
      if (execution.code === 124 || execution.code === 137) {
        return javaErrorVerdict(
          testCases,
          'TIME_LIMIT_EXCEEDED',
          `Time Limit Exceeded (>${JAVA_RUN_TIMEOUT_MS}ms). Java container process was killed.`,
          JAVA_RUN_TIMEOUT_MS
        );
      }
      if (execution.outputLimitExceeded) {
        return javaErrorVerdict(testCases, 'RUNTIME_ERROR', 'Java output exceeded the 2 MB limit.');
      }

      const lines = execution.stdout.split(/\r?\n/);
      const parsedResults: TestResult[] = [];
      let totalRuntime = 0;

      for (let index = 0; index < testCases.length; index++) {
        const testCase = testCases[index];
        const resultPrefix = `${nonce}|${index + 1}|`;
        const resultLine = lines.find((line) => line.startsWith(resultPrefix));
        const errorPrefix = `${nonce}|ERROR|${index + 1}|`;
        const errorLine = lines.find((line) => line.startsWith(errorPrefix));

        if (errorLine) {
          const encoded = errorLine.slice(errorPrefix.length);
          const detail = Buffer.from(encoded, 'base64').toString('utf8');
          return {
            status: 'RUNTIME_ERROR',
            passedCount: parsedResults.filter((result) => result.passed).length,
            totalCount: testCases.length,
            runtimeMs: Math.max(0, Math.round(totalRuntime / Math.max(parsedResults.length, 1))),
            results: [...parsedResults, {
              testIndex: index + 1,
              passed: false,
              input: testCase.input,
              expected: testCase.expected,
              error: detail,
              runtimeMs: 0,
            }],
            message: `Runtime Error: ${detail}`,
          };
        }

        if (!resultLine) {
          const output = execution.stderr.trim() || `Java container exited with code ${execution.code} without a result for test ${index + 1}.`;
          const isCompilationError = /\b(error:|cannot find symbol|javac)\b/i.test(output);
          const detail = isCompilationError ? `Compilation Error:\n${output}` : output;
          return {
            status: 'RUNTIME_ERROR',
            passedCount: parsedResults.filter((result) => result.passed).length,
            totalCount: testCases.length,
            runtimeMs: Math.max(0, Math.round(totalRuntime / Math.max(parsedResults.length, 1))),
            results: [...parsedResults, {
              testIndex: index + 1,
              passed: false,
              input: testCase.input,
              expected: testCase.expected,
              error: detail,
              runtimeMs: 0,
            }],
            message: `${isCompilationError ? 'Compilation Error' : 'Runtime Error'}: ${detail}`,
          };
        }

        const payload = resultLine.slice(resultPrefix.length);
        const separator = payload.indexOf('|');
        const runtimeMs = separator === -1 ? 0 : Number(payload.slice(0, separator));
        const actualText = separator === -1 ? '' : payload.slice(separator + 1);
        let actual: any;

        try {
          actual = JSON.parse(actualText);
        } catch {
          const detail = `Invalid result emitted by Java runner for test ${index + 1}.`;
          return javaErrorVerdict(testCases, 'RUNTIME_ERROR', detail);
        }

        const passed = deepEqual(actual, testCase.expected, comparisonOptions);
        totalRuntime += Number.isFinite(runtimeMs) ? runtimeMs : 0;
        parsedResults.push({
          testIndex: index + 1,
          passed,
          input: testCase.input,
          expected: testCase.expected,
          actual,
          runtimeMs: Number.isFinite(runtimeMs) ? Math.max(0, Math.round(runtimeMs)) : 0,
        });
      }

      if (execution.code !== 0) {
        const detail = execution.stderr.trim() || `Java process exited with code ${execution.code}.`;
        return javaErrorVerdict(testCases, 'RUNTIME_ERROR', `Runtime Error: ${detail}`);
      }

      const passedCount = parsedResults.filter((result) => result.passed).length;
      const accepted = passedCount === testCases.length;
      const averageRuntime = Math.max(1, Math.round(totalRuntime / testCases.length));
      return {
        status: accepted ? 'ACCEPTED' : 'WRONG_ANSWER',
        passedCount,
        totalCount: testCases.length,
        runtimeMs: averageRuntime,
        results: parsedResults,
        message: accepted
          ? 'All test cases passed in the Java runtime.'
          : `Failed on test case ${parsedResults.findIndex((result) => !result.passed) + 1} of ${testCases.length}.`,
      };
    } catch (error: any) {
      return javaErrorVerdict(testCases, 'RUNTIME_ERROR', error?.message || 'Java execution failed.');
    } finally {
      try {
        fs.rmSync(tempDir, { recursive: true, force: true });
      } catch {
        // Best effort cleanup; callers/tests verify no temporary directories remain.
      }
    }
  }
}

async function evaluateJavaSubmission(
  code: string,
  testCases: TestCase[],
  functionName?: string,
  comparisonOptions: ComparisonOptions = {}
): Promise<JudgeVerdict> {
  return new JavaRunner().run(code, testCases, functionName, comparisonOptions);
}

// ==========================================
// MASTER EVALUATOR ENTRYPOINT
// ==========================================
export async function evaluateSubmission(
  code: string,
  testCases: TestCase[],
  functionName?: string,
  language: string = 'javascript',
  comparisonOptions: ComparisonOptions = {},
  serializedProblemSignature?: string
): Promise<JudgeVerdict> {
  const normLang = language.toLowerCase().trim();
  const problemSignature = parseProblemSignature(serializedProblemSignature);
  const resolvedFunctionName = functionName || problemSignature?.functionName;

  if (normLang === 'cpp' || normLang === 'c++') {
    return evaluateCppSubmission(code, testCases, problemSignature?.cpp, comparisonOptions);
  }

  if (normLang === 'python' || normLang === 'py') {
    return evaluatePythonSubmission(code, testCases, resolvedFunctionName, comparisonOptions);
  }

  if (normLang === 'java') {
    return evaluateJavaSubmission(code, testCases, resolvedFunctionName, comparisonOptions);
  }

  // Default to JavaScript / TypeScript
  return evaluateJsSubmission(code, testCases, resolvedFunctionName, normLang, comparisonOptions);
}
