(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ZhikaCards = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const STOP_SUBJECTS = /^(?:这|那|它|他|她|其|此|该|以下|以上|上述|其中|因此|所以|但是|而且|并且|如果|当|所谓|什么|哪|谁|是否|如何|为什么|怎么|我们|你们|他们|本人|本文)$/;
  const STOP_TERMS = new Set([
    '学习', '学生', '可以', '需要', '进行', '使用', '能够', '包括', '包含', '例如', '比如', '主要', '同时',
    '内容', '方法', '问题', '过程', '结果', '情况', '部分', '不同', '相同', '相关', '重要', '一般', '通常',
    '通过', '以及', '或者', '并且', '但是', '因为', '所以', '如果', '那么', '这个', '那个', '这些', '那些',
    '我们', '你们', '他们', '一个', '一种', '一些', '一种', '不是', '就是', '具有', '具有', '利用', '依赖',
    '研究', '表明', '指出', '认为', '说明', '理论', '定义', '概念', '特点', '作用', '目的', '原因', '方式'
  ]);

  const CARD_TYPES = new Set(['vocab', 'qa', 'cloze', 'definition']);
  const DECORATIVE_SYMBOL_RE = /[\u25a0-\u25ff\u2600-\u27bf\u2b00-\u2bff\ue000-\uf8ff\ufffd\ufe0f\u20e3\p{Extended_Pictographic}]/gu;
  const CONTROL_CHARACTER_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;
  const CJK_RADICAL_RE = /[\u2e80-\u2eff]/g;
  const CJK_RADICAL_EQUIVALENTS = {
    '\u2ea0': '民', '\u2eb0': '纟', '\u2ec5': '见', '\u2ec6': '角', '\u2ec8': '讠', '\u2ec9': '贝',
    '\u2ecb': '车', '\u2ecc': '辶', '\u2ed0': '钅', '\u2ed3': '长', '\u2ed4': '门', '\u2ed8': '青',
    '\u2ed9': '韦', '\u2eda': '页', '\u2edb': '风', '\u2edc': '飞', '\u2ee2': '马', '\u2ee5': '鱼',
    '\u2ee6': '鸟', '\u2ee7': '卤', '\u2ee8': '麦', '\u2ee9': '黄', '\u2eea': '黾', '\u2eec': '齐',
    '\u2eee': '齿', '\u2ef0': '龙', '\u2ef3': '龟'
  };
  let zhWordSegmenter = null;

  function normalizeCompatibility(value) {
    let text = String(value == null ? '' : value);
    if (typeof text.normalize === 'function') {
      try {
        text = text.normalize('NFKC');
      } catch {
        // Older browsers may not support NFKC for every code point; the rest of the cleanup still runs.
      }
    }
    return text.replace(CJK_RADICAL_RE, (character) => CJK_RADICAL_EQUIVALENTS[character] || character);
  }

  function normalizeCardType(value) {
    const raw = String(value || '').trim().toLowerCase();
    if (CARD_TYPES.has(raw)) return raw;
    if (raw === '填空' || raw === '填空题') return 'cloze';
    if (raw === '定义' || raw === '定义卡') return 'definition';
    if (raw === '单词' || raw === '单词卡' || raw === '词汇' || raw === 'vocab' || raw === 'vocabulary') return 'vocab';
    if (raw === '问答' || raw === '问答卡') return 'qa';
    return 'qa';
  }

  function normalizeText(value) {
    return normalizeCompatibility(value)
      .replace(CONTROL_CHARACTER_RE, ' ')
      .replace(/\r\n?/g, '\n')
      .replace(DECORATIVE_SYMBOL_RE, '\n')
      .replace(/[\u00a0\u3000]/g, ' ')
      .replace(/[\u200b-\u200d\ufeff]/g, '')
      .replace(/([\u3400-\u9fff])[ \t]+(?=[\u3400-\u9fff])/g, '$1')
      .replace(/[ \t]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function stripListPrefix(line) {
    return line
      .replace(/^\s*(?:第?[一二三四五六七八九十百0-9]+[章节部分篇]\s*[：:、.\s-]+)/, '')
      .replace(/^\s*(?:\(?\d+[\.\)）、]|（\d+）|[一二三四五六七八九十]+[、.）)]|[-*•●▪·])\s*/, '')
      .trim();
  }

  function cleanSentence(value) {
    return stripListPrefix(String(value || '').replace(/\s+/g, ' ').trim())
      .replace(/^[,，、：:;；\s]+/, '')
      .replace(/[\s,，、：:]+$/g, '')
      .trim();
  }

  function isUsefulSentence(sentence) {
    const compact = sentence.replace(/\s/g, '');
    if (compact.length < 8 || compact.length > 260) return false;
    if (/^(?:第[一二三四五六七八九十百0-9]+[章节部分篇]|chapter\s+\d+)/i.test(sentence)) return false;
    if (/^\d+\s*\/\s*\d+$/.test(compact)) return false;
    if (/^(?:目录|contents|参考文献|references|思考题|练习题|小结|总结|本章|本节)[：:\s]*$/i.test(sentence)) return false;
    if (!/[\u3400-\u9fff]|[A-Za-z]{3,}/.test(compact)) return false;
    return true;
  }

  function splitSentences(text) {
    const normalized = normalizeText(text);
    if (!normalized) return [];
    const sentences = [];
    for (const rawLine of normalized.split(/\n+/)) {
      const line = rawLine.trim();
      if (!line) continue;
      const pieces = line.match(/[^。！？!?；;]+[。！？!?；;]?/g) || [line];
      for (const piece of pieces) {
        const sentence = cleanSentence(piece);
        if (isUsefulSentence(sentence)) sentences.push(sentence);
      }
    }
    return sentences;
  }

  function stripTerminalPunctuation(value) {
    return String(value || '').replace(/[。！？!?；;，,\s]+$/g, '').trim();
  }

  function trimSource(sentence, maxLength) {
    const limit = maxLength || 110;
    const clean = String(sentence == null ? '' : sentence).replace(/\s+/g, ' ').trim();
    return clean.length > limit ? `${clean.slice(0, limit - 1)}…` : clean;
  }

  function stableHash(value) {
    let hash = 2166136261;
    const input = String(value || '');
    for (let index = 0; index < input.length; index += 1) {
      hash ^= input.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  function uniqueId(prefix, question, answer, index) {
    return `${prefix}-${index + 1}-${stableHash(`${question}|${answer}`)}`;
  }

  function findStandaloneCopula(sentence) {
    if (typeof Intl === 'undefined' || typeof Intl.Segmenter !== 'function') return -1;
    if (!zhWordSegmenter) {
      try {
        zhWordSegmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' });
      } catch {
        return -1;
      }
    }
    for (const part of zhWordSegmenter.segment(sentence)) {
      if (part.segment === '是' && part.isWordLike !== false) return part.index;
    }
    return -1;
  }

  function isBadSubject(subject) {
    const clean = stripTerminalPunctuation(subject).replace(/^[“”"'《》【】\[\]（）()]+|[“”"'《》【】\[\]（）()]+$/g, '').trim();
    if (clean.length < 2 || clean.length > 30) return true;
    if (STOP_SUBJECTS.test(clean)) return true;
    if (/[，,。！？!?；;：:、/\\|｜]/.test(clean)) return true;
    if (/[\u25a0-\u25ff\u2600-\u27bf\ue000-\uf8ff\ufffd]/.test(clean)) return true;
    if (/^(?:所谓|什么|哪|谁|是否|如何|为什么|怎么)/.test(clean)) return true;
    if (/(?:指出|表明|说明|认为|显示|发现)/.test(clean)) return true;
    if (/(?:就|也|都|还|才|只|不|没|最|很|更|可|能|会|要|应|应该)$/.test(clean)) return true;
    return false;
  }

  function buildCard(type, question, answer, sentence, index, prefix) {
    const cleanQuestion = cleanSentence(question).replace(/[。；;]+$/g, '');
    const cleanAnswer = stripTerminalPunctuation(answer);
    return {
      id: uniqueId(prefix || 'local', cleanQuestion, cleanAnswer, index || 0),
      type,
      question: cleanQuestion,
      answer: cleanAnswer,
      source: trimSource(sentence),
      known: false
    };
  }

  function cardFromSentence(sentence, index, prefix) {
    const body = stripTerminalPunctuation(sentence);
    if (!body) return null;

    const splitMatch = body.match(/^(.{2,24}?)(?:将|把)(.{2,24}?)(?:分为|划分为|可分为)(.{3,160})$/);
    if (splitMatch && !isBadSubject(splitMatch[1]) && !isBadSubject(splitMatch[2])) {
      const subject = stripTerminalPunctuation(splitMatch[1]);
      const target = stripTerminalPunctuation(splitMatch[2]);
      const details = stripTerminalPunctuation(splitMatch[3]).replace(/^[：:]\s*/, '');
      if (details.length >= 2) {
        return buildCard('qa', `“${subject}”把“${target}”分为哪些部分？`, details, sentence, index, prefix);
      }
    }

    const bySubject = body.match(/^(.{2,30}?)(由)(.{2,80}?)(?:组成|构成)$/);
    if (bySubject && !isBadSubject(bySubject[1])) {
      const subject = stripTerminalPunctuation(bySubject[1]);
      const parts = stripTerminalPunctuation(bySubject[3]);
      if (parts.length >= 2) {
        return buildCard('qa', `“${subject}”由什么组成？`, parts, sentence, index, prefix);
      }
    }

    const decideMatch = body.match(/^(.{2,28}?)(?:由)(.{2,90}?)(?:决定|影响|控制|调节)$/);
    if (decideMatch && !isBadSubject(decideMatch[1])) {
      const subject = stripTerminalPunctuation(decideMatch[1]);
      const factors = stripTerminalPunctuation(decideMatch[2]);
      if (factors.length >= 2) {
        return buildCard('qa', `“${subject}”由什么决定？`, factors, sentence, index, prefix);
      }
    }

    const enumMatch = body.match(/^(.{2,30}?)(主要包括|包括|包含|可分为|分为|可划分为|划分为|主要有)(.{4,160})$/);
    if (enumMatch && !isBadSubject(enumMatch[1])) {
      const subject = stripTerminalPunctuation(enumMatch[1]);
      const verb = enumMatch[2];
      const details = stripTerminalPunctuation(enumMatch[3]).replace(/^[：:]\s*/, '');
      if (details.length >= 2) {
        const question = /分为|划分为/.test(verb)
          ? `“${subject}”分为哪些部分？`
          : /主要有/.test(verb)
            ? `“${subject}”主要有哪些？`
            : `“${subject}”包括哪些内容？`;
        return buildCard('qa', question, details, sentence, index, prefix);
      }
    }

    const colonList = body.match(/^([^：:，,。；;！？!?]{2,24})[：:]\s*([^：:]{4,160})$/);
    if (colonList && !isBadSubject(colonList[1]) && /[、，,]|以及|和/.test(colonList[2])) {
      const subject = stripTerminalPunctuation(colonList[1]);
      const details = stripTerminalPunctuation(colonList[2]).replace(/^[：:]\s*/, '');
      if (details.length >= 4) {
        return buildCard('qa', `“${subject}”包括哪些内容？`, details, sentence, index, prefix);
      }
    }

    const definitionMatch = body.match(/^(.{2,30}?)(是指|指的是|被定义为|定义为|意思是|就是)(.{4,160})$/);
    if (definitionMatch && !isBadSubject(definitionMatch[1])) {
      const subject = stripTerminalPunctuation(definitionMatch[1]);
      const meaning = stripTerminalPunctuation(definitionMatch[3]).replace(/^[：:]\s*/, '');
      if (meaning.length >= 4) {
        return buildCard('definition', `“${subject}”是什么？`, meaning, sentence, index, prefix);
      }
    }

    const purposeMatch = body.match(/^(.{2,28}?)(?:的作用是|作用是|的功能是|功能是)(.{3,140})$/);
    if (purposeMatch && !isBadSubject(purposeMatch[1])) {
      return buildCard('qa', `“${stripTerminalPunctuation(purposeMatch[1])}”的作用是什么？`, purposeMatch[2], sentence, index, prefix);
    }

    const featureMatch = body.match(/^(.{2,28}?)(?:的特点是|特点是)(.{3,140})$/);
    if (featureMatch && !isBadSubject(featureMatch[1])) {
      return buildCard('qa', `“${stripTerminalPunctuation(featureMatch[1])}”有什么特点？`, featureMatch[2], sentence, index, prefix);
    }

    const reasonMatch = body.match(/^(.{2,28}?)(?:的原因是|原因是)(.{3,140})$/);
    if (reasonMatch && !isBadSubject(reasonMatch[1])) {
      return buildCard('qa', `“${stripTerminalPunctuation(reasonMatch[1])}”的原因是什么？`, reasonMatch[2], sentence, index, prefix);
    }

    const goalMatch = body.match(/^(.{2,28}?)(?:的目的是|目的是|目的在于|旨在)(.{3,140})$/);
    if (goalMatch && !isBadSubject(goalMatch[1])) {
      return buildCard('qa', `“${stripTerminalPunctuation(goalMatch[1])}”的目的是什么？`, goalMatch[2], sentence, index, prefix);
    }

    const benefitMatch = body.match(/^(.{2,28}?)(有助于|有利于|能够|能促进|可以提高|能提高|会提高|可提高)(.{3,140})$/);
    if (benefitMatch && !isBadSubject(benefitMatch[1])) {
      const predicate = `${benefitMatch[2]}${benefitMatch[3]}`;
      return buildCard('qa', `“${stripTerminalPunctuation(benefitMatch[1])}”有什么作用？`, predicate, sentence, index, prefix);
    }

    const effectMatch = body.match(/^(.{2,26}?)(?:会|能|可以)?(导致|引起|产生|促进|影响)(.{3,120})$/);
    if (effectMatch && !isBadSubject(effectMatch[1])) {
      const subject = stripTerminalPunctuation(effectMatch[1]);
      const verb = effectMatch[2];
      const result = stripTerminalPunctuation(effectMatch[3]);
      return buildCard('qa', `“${subject}”${verb}了什么？`, result, sentence, index, prefix);
    }

    const explainMatch = body.match(/^(.{2,28}?)(?:指出|表明|说明|证明|意味着|认为)(.{4,150})$/);
    if (explainMatch && !isBadSubject(explainMatch[1])) {
      const verb = body.slice(explainMatch[1].length, explainMatch[1].length + 2);
      return buildCard('qa', `根据资料，“${stripTerminalPunctuation(explainMatch[1])}”${verb}了什么？`, explainMatch[2], sentence, index, prefix);
    }

    const compareMatch = body.match(/^(.{2,24}?)比(.{2,24}?)(更|还|要)(.{2,120})$/);
    if (compareMatch && !isBadSubject(compareMatch[1]) && !isBadSubject(compareMatch[2])) {
      const relation = `${compareMatch[3]}${compareMatch[4]}`;
      return buildCard('qa', `“${stripTerminalPunctuation(compareMatch[1])}”相比“${stripTerminalPunctuation(compareMatch[2])}”怎么样？`, relation, sentence, index, prefix);
    }

    const copulaIndex = findStandaloneCopula(body);
    if (copulaIndex >= 2) {
      const subject = stripTerminalPunctuation(body.slice(0, copulaIndex));
      const rawMeaning = body.slice(copulaIndex + 1).trim();
      const meaning = stripTerminalPunctuation(rawMeaning).replace(/^[：:]\s*/, '');
      if (!isBadSubject(subject) && !/[，,；;]/.test(rawMeaning) && !/^[，,。、；;：:！？!?]/.test(rawMeaning) && meaning.length >= 4 && meaning.length <= 160 && !/^(?:因为|由于|为了|通过|由|在|对|向|把|将|被|如果|虽然|但是|可是|而且|并且|或者|还是)/.test(meaning)) {
        return buildCard('definition', `“${subject}”是什么？`, meaning, sentence, index, prefix);
      }
    }

    return null;
  }

  const OUTLINE_SECTION_KINDS = new Map([
    ['发展过程', 'process'], ['形成过程', 'process'], ['演变过程', 'process'], ['发展历程', 'process'], ['历史进程', 'process'],
    ['核心内容', 'core'], ['主要内容', 'core'], ['基本内容', 'core'], ['核心观点', 'core'], ['主要观点', 'core'], ['科学内涵', 'core'],
    ['确立会议', 'meeting'], ['指导地位的确立', 'meeting'], ['确立标志', 'meeting']
  ]);

  function polishOutlinePunctuation(text) {
    return String(text || '')
      .replace(/,/g, '，')
      .replace(/;/g, '；')
      .replace(/:/g, '：')
      .replace(/\(/g, '（')
      .replace(/\)/g, '）')
      .replace(/[ \t\u3000]+/g, ' ')
      .trim();
  }

  function outlineTokens(value) {
    let text = normalizeCompatibility(value);
    text = text.replace(/[（(]\s*注\s*[:：][\s\S]{0,100}?生成\s*[）)]/g, '\n');
    text = text.replace(CONTROL_CHARACTER_RE, '\n').replace(/\r\n?/g, '\n');
    return text
      .split(/\n+/)
      .map((line) => polishOutlinePunctuation(line))
      .filter(Boolean);
  }

  function isOutlineHeadingLike(token) {
    const clean = String(token || '').replace(/[：:]\s*$/, '').trim();
    if (clean.length < 2 || clean.length > 18) return false;
    if (!/^[\u3400-\u9fff]+$/.test(clean)) return false;
    return !/[，,、；;。！？!?（）()：:]/.test(clean);
  }

  function parseOutlineTopics(value) {
    const tokens = outlineTokens(value);
    const topics = [];
    let topic = null;
    let section = null;

    const finishSection = () => {
      if (!topic || !section) return;
      if (!section.raw.length) {
        section = null;
        return;
      }
      const items = section.kind === 'core'
        ? section.raw.slice()
        : [section.raw.join('').replace(/\s+/g, ' ').trim()].filter(Boolean);
      if (items.length) topic.sections.push({ kind: section.kind, items });
      section = null;
    };

    for (const token of tokens) {
      const numberedTopic = token.match(/^([一二三四五六七八九十百]+)[、.．]\s*(.+)$/);
      if (numberedTopic) {
        finishSection();
        if (topic && topic.sections.length) topics.push(topic);
        topic = { name: stripTerminalPunctuation(numberedTopic[2]).trim(), sections: [] };
        continue;
      }
      if (!topic) continue;

      const headingKey = token.replace(/[：:]\s*$/, '').trim();
      const kind = OUTLINE_SECTION_KINDS.get(headingKey);
      if (kind) {
        finishSection();
        section = { kind, raw: [] };
        continue;
      }
      if (isOutlineHeadingLike(token)) {
        finishSection();
        continue;
      }
      if (!section) continue;

      if (section.kind === 'core') {
        const startsItem = /^[^：:]{1,16}[：:]\s*\S/.test(token);
        if (startsItem || !section.raw.length) section.raw.push(token);
        else section.raw[section.raw.length - 1] += token;
      } else {
        section.raw.push(token);
      }
    }
    finishSection();
    if (topic && topic.sections.length) topics.push(topic);
    return topics;
  }

  function generateOutlineCards(value, prefix) {
    const topics = parseOutlineTopics(value);
    if (!topics.length) return [];
    const cards = [];
    const add = (type, question, answer, source) => {
      const cleanAnswer = stripTerminalPunctuation(answer).trim();
      if (!cleanAnswer || cleanAnswer.length > 160) return false;
      cards.push(buildCard(type, question, cleanAnswer, source, cards.length, prefix || 'outline'));
      return true;
    };

    for (const topic of topics) {
      const name = topic.name;
      for (const section of topic.sections) {
        if (section.kind === 'process') {
          const block = section.items[0];
          if (!block) continue;
          let added = 0;
          const segments = block.split(/[；;]/).map((part) => part.trim()).filter(Boolean);
          for (const rawSegment of segments) {
            const segment = stripTerminalPunctuation(rawSegment).trim();
            const labelMatch = segment.match(/^([^：:]{2,14})[：:]\s*(.{2,120})$/);
            if (labelMatch && !/^\d/.test(labelMatch[1])) {
              const label = stripTerminalPunctuation(labelMatch[1]).trim();
              const detail = stripTerminalPunctuation(labelMatch[2]).trim();
              if (detail.length >= 2 && add('qa', `${name}在“${label}”阶段对应什么？`, detail, rawSegment)) added += 1;
              continue;
            }
            const timeline = segment.match(/^(\d{4})(?:年)?\s*(.{2,100})$/);
            if (timeline) {
              const year = `${timeline[1]}年`;
              const event = timeline[2].trim();
              const question = /^(?:首次提出|正式提出|提出|正式确立|确立为|写入党章|载入党章|加入党章)/.test(event)
                ? `${name}于哪一年${event}？`
                : `${name}发展过程中，“${event}”对应哪一年？`;
              if (add('qa', question, year, rawSegment)) added += 1;
              continue;
            }
            const later = segment.match(/^(建国后|新中国成立后|改革开放以来|党的十八大以来|新时代|进入新时代)(.{2,80})$/);
            if (later) {
              if (add('qa', `${name}${later[1]}的发展情况是什么？`, later[2], rawSegment)) added += 1;
            }
          }
          if (!added && block.length <= 140) add('qa', `${name}的发展过程是什么？`, block, block);
        } else if (section.kind === 'core') {
          for (const rawItem of section.items) {
            const item = stripTerminalPunctuation(rawItem).trim();
            const match = item.match(/^([^：:]{1,16})[：:]\s*(.+)$/);
            if (!match) continue;
            const label = stripTerminalPunctuation(match[1]).trim();
            const detail = stripTerminalPunctuation(match[2]).trim();
            if (!label || detail.length < 1) continue;
            let question;
            if (/^(?:解决问题|回答的问题|核心问题)$/.test(label)) question = `${name}要解决的问题是什么？`;
            else if (/^活的灵魂$/.test(label)) question = `${name}的活的灵魂包括哪些内容？`;
            else question = `${name}的${label}是什么？`;
            add('qa', question, detail, item);
          }
        } else if (section.kind === 'meeting') {
          const block = stripTerminalPunctuation(section.items[0] || '').trim();
          if (!block) continue;
          const colon = block.match(/^([^：:]{2,60})[：:]\s*(.{2,120})$/);
          if (colon) {
            const meeting = stripTerminalPunctuation(colon[1]).trim();
            const action = stripTerminalPunctuation(colon[2]).trim();
            add('qa', `${name}的确立会议是什么？`, meeting, block);
            add('qa', `${name}在${meeting}上被如何确立？`, action, block);
          } else {
            add('qa', `${name}的确立会议是什么？`, block, block);
          }
        }
      }
    }
    return cards;
  }

  function clozeCandidates(sentence) {
    const candidates = [];
    const add = (value) => {
      const clean = stripTerminalPunctuation(value).replace(/^[：:，,\s]+|[：:，,\s]+$/g, '').trim();
      if (clean.length >= 2 && clean.length <= 28 && !STOP_TERMS.has(clean) && !candidates.includes(clean)) {
        candidates.push(clean);
      }
    };

    const quoted = sentence.match(/[“"「『《]([^”"」』》]{2,18})[”"」』》]/g) || [];
    for (const chunk of quoted) add(chunk.replace(/^[“"「『《]|[”"」』》]$/g, ''));

    const namedPatterns = [
      /(?:称为|叫做|简称|又称为|又称|定义为)([^，,。；;！？!?]{2,18})/g,
      /(?:具有|拥有|具备)([^，,。；;！？!?]{2,14})/g,
      /(?:用于|用来|旨在|利用|依赖|基于)([^，,。；;！？!?]{2,14})/g
    ];
    for (const pattern of namedPatterns) {
      let match;
      while ((match = pattern.exec(sentence))) add(match[1]);
    }

    const numberUnit = sentence.match(/\d+(?:\.\d+)?\s*(?:%|％|年|个月|月|周|天|小时|分钟|秒|米|千米|公里|kg|g|MB|GB|个|种|类|条|次|步|项)/ig) || [];
    numberUnit.forEach(add);

    const english = sentence.match(/\b[A-Za-z][A-Za-z0-9+#._-]{2,24}\b/g) || [];
    english.forEach((term) => {
      if (!/^(?:the|and|for|with|from|that|this|are|was|were|have|has|its|into|not|but)$/i.test(term)) add(term);
    });

    return candidates;
  }

  function makeCloze(sentence, index, prefix) {
    const candidates = clozeCandidates(sentence);
    for (const candidate of candidates) {
      const position = sentence.indexOf(candidate);
      if (position < 0) continue;
      const question = `${sentence.slice(0, position)}____${sentence.slice(position + candidate.length)}`
        .replace(/[。；;]\s*$/, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!question.includes('____') || question.replace(/____/g, '').replace(/[。！？!?；;，,\s]/g, '').length < 3) continue;
      if (question.replace(/____/g, '').replace(/\s/g, '').length > 80) continue;
      return buildCard('cloze', question, candidate, sentence, index, prefix);
    }
    return null;
  }

  function generateLocalCards(text, options) {
    const normalized = normalizeText(text);
    if (!normalized || normalized.replace(/\s/g, '').length < 8) return [];
    const settings = options || {};
    const requestedMax = Number(settings.maxCards);
    const maxCards = Number.isFinite(requestedMax) ? Math.max(1, Math.min(60, Math.floor(requestedMax))) : 24;
    const prefix = settings.prefix || 'local';
    const outlineCards = generateOutlineCards(text, prefix);
    if (outlineCards.length) return outlineCards.slice(0, maxCards);
    const sentences = splitSentences(normalized);
    if (!sentences.length) return [];
    const cards = [];
    const seen = new Set();

    for (let index = 0; index < sentences.length && cards.length < maxCards; index += 1) {
      const sentence = sentences[index];
      let card = cardFromSentence(sentence, cards.length, prefix);
      if (!card && settings.includeCloze !== false) {
        card = makeCloze(sentence, cards.length, prefix);
      }
      if (!card) continue;
      const signature = `${card.type}|${card.question.replace(/\s/g, '').toLowerCase()}|${card.answer.replace(/\s/g, '').toLowerCase()}`;
      if (seen.has(signature)) continue;
      seen.add(signature);
      cards.push(card);
    }

    return cards;
  }

  function extractJsonCandidate(raw) {
    const cleaned = String(raw || '')
      .trim()
      .replace(/^```(?:json|JSON)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (!cleaned) return null;
    try {
      return JSON.parse(cleaned);
    } catch {
      const arrayStart = cleaned.indexOf('[');
      const arrayEnd = cleaned.lastIndexOf(']');
      if (arrayStart >= 0 && arrayEnd > arrayStart) {
        try { return JSON.parse(cleaned.slice(arrayStart, arrayEnd + 1)); } catch {}
      }
      const objectStart = cleaned.indexOf('{');
      const objectEnd = cleaned.lastIndexOf('}');
      if (objectStart >= 0 && objectEnd > objectStart) {
        try { return JSON.parse(cleaned.slice(objectStart, objectEnd + 1)); } catch {}
      }
      return null;
    }
  }

  function parseAiCardsResponse(raw, maxCardsLimit) {
    const parsed = extractJsonCandidate(raw);
    if (!parsed) return [];
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.cards)
        ? parsed.cards
        : Array.isArray(parsed.flashcards)
          ? parsed.flashcards
          : [];
    const requestedMax = Number(maxCardsLimit);
    const limit = Number.isFinite(requestedMax) ? Math.max(1, Math.min(60, Math.floor(requestedMax))) : 60;
    const cards = [];
    const seen = new Set();

    for (const item of list) {
      if (!item || typeof item !== 'object' || cards.length >= limit) continue;
      const rawQuestion = item.question ?? item.front ?? item.q ?? '';
      const rawAnswer = item.answer ?? item.back ?? item.a ?? '';
      if (typeof rawQuestion !== 'string' || typeof rawAnswer !== 'string') continue;
      let question = cleanSentence(rawQuestion);
      let answer = stripTerminalPunctuation(rawAnswer);
      if (!question || !answer || question.length < 2 || answer.length < 1) continue;

      let type = normalizeCardType(item.type);
      if (type === 'cloze') {
        if (!/_{2,}|（\s*）|\(\s*\)/.test(question)) type = 'qa';
        else question = question.replace(/（\s*）|\(\s*\)|_{2,}/, '____');
      }

      const source = typeof item.source === 'string' && item.source.trim()
        ? trimSource(item.source.trim(), 130)
        : 'AI 依据你提供的资料生成';
      const signature = `${type}|${question.replace(/\s/g, '').toLowerCase()}|${answer.replace(/\s/g, '').toLowerCase()}`;
      if (seen.has(signature)) continue;
      seen.add(signature);
      const card = {
        id: uniqueId('ai', question, answer, cards.length),
        type,
        question,
        answer,
        source,
        known: false
      };
      if (type === 'vocab') {
        card.word = typeof item.word === 'string' && item.word.trim() ? item.word.trim() : question;
        card.meaning = answer;
        card.phonetic = typeof item.phonetic === 'string' ? item.phonetic.trim() : '';
        card.example = typeof item.example === 'string' ? item.example.trim() : '';
      }
      cards.push(card);
    }
    return cards;
  }

  function compactEvidence(value) {
    return String(value == null ? '' : value)
      .toLowerCase()
      .replace(/\s+/g, '')
      .replace(/[\p{P}\p{S}]/gu, '');
  }

  function validateAiCards(cards, sourceText) {
    const source = compactEvidence(sourceText);
    const accepted = [];
    const rejected = [];
    for (const [index, card] of (Array.isArray(cards) ? cards : []).entries()) {
      if (!card || typeof card !== 'object') continue;
      const question = String(card.question || '');
      const answer = String(card.answer || '');
      const evidence = compactEvidence(card.source);
      const compactAnswer = compactEvidence(answer);
      const reject = (reason) => rejected.push({ index, question, answer, reason });

      if (compactAnswer.length < 1) { reject('缺少答案'); continue; }
      if (!evidence || evidence.length < 4 || !source.includes(evidence)) { reject('原文依据未在资料中找到'); continue; }
      if (!source.includes(compactAnswer)) { reject('答案未在原文中找到'); continue; }
      if (card.type === 'cloze') {
        const blanks = question.match(/_{2,}/g) || [];
        if (blanks.length !== 1) { reject('填空题必须且只能有一个空格'); continue; }
        const restored = compactEvidence(question.replace(/_{2,}/g, answer));
        if (!restored || !source.includes(restored)) { reject('答案填回后与原文不一致'); continue; }
      }
      accepted.push(card);
    }
    return { cards: accepted, rejected };
  }

  function buildAiCardPrompt(text, count) {
    const source = normalizeText(text);
    const requestedCount = Number(count);
    const cardCount = Number.isFinite(requestedCount) ? Math.max(6, Math.min(48, Math.floor(requestedCount))) : 24;
    const excerpt = source.slice(0, 12000);
    const truncated = source.length > excerpt.length;
    return [
      '你是一位严谨的大学课程助教。请只根据下面的资料制作能直接用于检索练习的复习闪卡，不得补充资料中没有的事实，不得把猜测写成答案。',
      '',
      '先判断资料类型，再选择最合适的题型：',
      'A. 英语词汇表（单词或词组 + 音标 + 词性 + 中文释义）：一个词条只出一张 vocab 卡；question 填英文词头，answer 填“词性 + 完整中文释义”，phonetic 填原音标，source 复制原词条。不要把多个词条连成填空或问答。',
      'B. 中文笔记或课件：优先覆盖定义、分类、步骤、因果、作用和易混淆概念；不要出空泛的“本章讲了什么”。',
      '',
      '质量规则（必须遵守）：',
      `1. 生成 ${cardCount} 张左右的卡片，并遵循“一张卡只考一个事实”：不要把多个并列要点塞进同一题；问题要脱离原文也能独立看懂，答案要短而明确。`,
      '2. 每张卡片只能使用 qa、cloze、definition、vocab 四种类型。',
      '3. qa 用于明确的问题与答案；definition 用于术语定义；vocab 用于英语单词，并尽量提供 phonetic 和 example。',
      '4. cloze 只能取资料中的一个完整句子，把其中一个完整、关键、有区分度的词或数字替换成 ____；整题必须且只能有一个 ____。不得挖半个词、虚词、标点或无关内容；把答案填回去必须能原样读通。拿不准时改用 qa，不要硬做填空。',
      '5. source 必须是能从资料中逐字核对到的连续原文或忠实短摘录，不得编造出处，不要用“根据资料”等笼统描述。',
      '6. 不要重复出题。若资料太少、乱码、词条不完整或没有可考查的知识点，就少出几张甚至返回空数组 []，不要凑数。',
      '7. 只输出 JSON 数组，不要 Markdown 代码块，不要额外解释。',
      '',
      '输出格式：',
      '[',
      '  {"type":"qa","question":"……？","answer":"……","source":"原文依据"},',
      '  {"type":"cloze","question":"……____……","answer":"关键词","source":"原文依据"}',
      '  {"type":"definition","question":"……是什么？","answer":"……","source":"原文依据"}',
      '  {"type":"vocab","question":"word","answer":"释义","phonetic":"/.../","example":"例句","source":"原文依据"}',
      ']',
      '',
      `资料${truncated ? `（以下为前 ${excerpt.length} 字）` : ''}：`,
      excerpt
    ].join('\n');
  }

  function csvEscape(value) {
    const text = String(value == null ? '' : value);
    return `"${text.replace(/"/g, '""')}"`;
  }

  function exportAnkiCsv(cards) {
    const rows = ['Front,Back,Tags'];
    for (const card of Array.isArray(cards) ? cards : []) {
      if (!card || !String(card.question || '').trim() || !String(card.answer || '').trim()) continue;
      const labels = { vocab: '单词', qa: '问答', cloze: '填空', definition: '定义' };
      const tag = `知卡 AI闪卡 ${labels[card.type] || '问答'}`;
      rows.push([csvEscape(card.question), csvEscape(card.answer), csvEscape(tag)].join(','));
    }
    return `\ufeff${rows.join('\r\n')}\r\n`;
  }

  function formatQaText(cards) {
    const usable = (Array.isArray(cards) ? cards : []).filter((card) => card && String(card.question || '').trim() && String(card.answer || '').trim());
    if (!usable.length) return '';
    const lines = [`知卡复习清单（共 ${usable.length} 张）`, ''];
    usable.forEach((card, index) => {
      const typeLabel = { vocab: '单词', qa: '问答', cloze: '填空', definition: '定义' }[card.type] || '问答';
      lines.push(`${index + 1}. 【${typeLabel}】 ${String(card.question).trim()}`);
      lines.push(`答：${String(card.answer).trim()}`);
      lines.push('');
    });
    return lines.join('\n').trim();
  }

  return {
    normalizeText,
    normalizeCardType,
    splitSentences,
    generateLocalCards,
    parseAiCardsResponse,
    validateAiCards,
    buildAiCardPrompt,
    exportAnkiCsv,
    formatQaText
  };
});
