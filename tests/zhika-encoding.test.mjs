import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeTextBytes, scoreDecodedText } from '../zhika/encoding.mjs';

test('自动识别 UTF-8、UTF-8 BOM 和 GBK/GB18030 中文文本', () => {
  const utf8 = new TextEncoder().encode('中文测试');
  const utf8Result = decodeTextBytes(utf8);
  assert.equal(utf8Result.text, '中文测试');
  assert.equal(utf8Result.encoding, 'UTF-8');

  const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]);
  const bomResult = decodeTextBytes(bom);
  assert.equal(bomResult.text, '中文测试');
  assert.equal(bomResult.encoding, 'UTF-8 BOM');

  const gbkResult = decodeTextBytes(new Uint8Array([0xd6, 0xd0, 0xce, 0xc4]));
  assert.equal(gbkResult.text, '中文');
  assert.match(gbkResult.encoding, /GB/);
  assert.ok(scoreDecodedText('中文测试') > scoreDecodedText('�锟斤拷'));
});
