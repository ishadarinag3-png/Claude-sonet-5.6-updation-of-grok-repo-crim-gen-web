import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ACADEMY_COURSES,
  DRAFTING_TEMPLATES,
  OFFICIAL_AUTHORITATIVE_SOURCES,
  PUNJAB_COURT_GLOSSARY,
  SAMPLE_JUDGMENTS,
  STATUTE_TRANSITION_TABLE,
} from '../../lib/legal-data';
import { ACADEMY_COURSE_METADATA } from '../../lib/course-metadata';
import { CRIMINAL_CASE_ROADMAP } from '../../lib/roadmap-data';
import {
  EARLY_PHASE_STATUS,
  ENGINEERING_PHASE_STATUS,
  EXTENDED_PHASES,
  FOUNDATION_LINKS,
  LEARNING_BENCH_STEPS,
  ROADMAP_GROUPS,
  ROADMAP_PHASE_COUNT,
} from '../../lib/development-roadmap';
import { getUiStrings } from '../../lib/i18n/ui-strings';
import { ACADEMIC_STUDY_PHASES } from '../../lib/academic-phases/registry';
import { MEDIA_ASSET_REGISTRY } from '../../lib/design/media-registry';
import {
  ALL_PRECEDENT_LIBRARY_RECORDS,
  DRAFT_UNVERIFIED_PRECEDENT_RECORDS,
  INITIAL_SOURCE_REGISTRY,
  SAMPLE_PRECEDENT_RECORDS,
  SAMPLE_STUDY_CHANGE_NOTICES,
} from '../../lib/phase07/precedent-data';

/**
 * Residual audit of the static data/registry modules only. Structural
 * integrity guards: no legal content, citation or curriculum text is
 * asserted here beyond identity/marker/claim structure.
 */
const POLLUTED = new Set(['__proto__', 'constructor', 'prototype']);

function assertUnique(label: string, values: readonly (string | number)[]): void {
  assert.equal(new Set(values).size, values.length, `${label} must be unique`);
  for (const value of values) {
    assert.equal(POLLUTED.has(String(value)), false, `${label} polluted key ${value}`);
    assert.ok(String(value).trim().length > 0, `${label} blank value`);
  }
}

function walkStrings(value: unknown, seen = new WeakSet<object>()): string[] {
  if (typeof value === 'string') return [value];
  if (!value || typeof value !== 'object' || seen.has(value)) return [];
  seen.add(value);
  return Object.values(value).flatMap((nested) => walkStrings(nested, seen));
}

function jpegDimensions(path: string): { width: number; height: number } {
  const buf = readFileSync(path);
  assert.equal(buf[0], 0xff);
  assert.equal(buf[1], 0xd8, `${path} is not a JPEG`);
  let offset = 2;
  while (offset + 9 < buf.length) {
    assert.equal(buf[offset], 0xff, `${path} malformed JPEG marker`);
    const marker = buf[offset + 1];
    const length = buf.readUInt16BE(offset + 2);
    // SOF0/SOF1/SOF2 carry frame dimensions.
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  throw new Error(`${path} has no JPEG SOF segment`);
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

describe('infra-dataregistries: identities are unique and unpolluted', () => {
  it('legal-data / course-metadata / roadmap identities', () => {
    assertUnique('course ids', ACADEMY_COURSES.map((c) => c.id));
    assertUnique('course slugs', ACADEMY_COURSES.map((c) => c.slug));
    assertUnique('module numbers', ACADEMY_COURSES.map((c) => c.moduleNumber));
    const lessons = ACADEMY_COURSES.flatMap((c) => c.lessons);
    assertUnique('lesson ids', lessons.map((l) => l.id));
    assertUnique('lesson slugs', lessons.map((l) => l.slug));
    assertUnique('mcq ids', lessons.flatMap((l) => l.mcqs.map((m) => m.id)));
    assertUnique('glossary ids', PUNJAB_COURT_GLOSSARY.map((g) => g.id));
    assertUnique('statute topics', STATUTE_TRANSITION_TABLE.map((s) => s.topic));
    assertUnique('template ids', DRAFTING_TEMPLATES.map((t) => t.id));
    assertUnique('sample judgment ids', SAMPLE_JUDGMENTS.map((j) => j.id));
    assertUnique('sample judgment slugs', SAMPLE_JUDGMENTS.map((j) => j.slug));
    assertUnique('metadata course ids', ACADEMY_COURSE_METADATA.map((c) => c.id));
    assertUnique(
      'metadata lesson ids',
      ACADEMY_COURSE_METADATA.flatMap((c) => c.lessons.map((l) => l.id)),
    );
    assertUnique('roadmap stage ids', CRIMINAL_CASE_ROADMAP.map((s) => s.id));
    assertUnique('roadmap stage codes', CRIMINAL_CASE_ROADMAP.map((s) => s.stageCode));
    // Cross-registry slug collisions would make slug lookups ambiguous.
    const slugs = [
      ...ACADEMY_COURSES.map((c) => c.slug),
      ...lessons.map((l) => l.slug),
      ...ALL_PRECEDENT_LIBRARY_RECORDS.map((r) => r.slug),
      ...SAMPLE_JUDGMENTS.map((j) => j.slug),
    ];
    assertUnique('cross-registry slugs', slugs);
    for (const course of ACADEMY_COURSES) {
      for (const lesson of course.lessons) assert.equal(lesson.courseSlug, course.slug);
    }
  });

  it('registry identities (academic, media, precedent, sources, notices)', () => {
    assertUnique('academic phases', ACADEMIC_STUDY_PHASES.map((p) => p.academicPhase));
    // CLPAV4 phase numbers are unique among AC companions; OPS34–OPS40
    // operational supplements deliberately share phase numbers 34–40
    // with AC34–AC40 under distinct companion ids (re-homed 2026-12-27).
    assertUnique(
      'academic clpav phases',
      ACADEMIC_STUDY_PHASES.filter((p) => p.academicPhase.startsWith('AC')).map((p) => p.clpavPhase),
    );
    assert.deepEqual(
      ACADEMIC_STUDY_PHASES.filter((p) => p.academicPhase.startsWith('OPS')).map((p) => p.clpavPhase),
      [34, 35, 36, 37, 38, 39, 40],
    );
    assertUnique(
      'academic chapter ids',
      ACADEMIC_STUDY_PHASES.map((p) => p.proposedChapterId),
    );
    assertUnique('media asset ids', MEDIA_ASSET_REGISTRY.map((a) => a.assetId));
    assertUnique('media filenames', MEDIA_ASSET_REGISTRY.map((a) => a.filename));
    assertUnique('source ids', INITIAL_SOURCE_REGISTRY.map((s) => s.sourceId));
    assertUnique('source urls', INITIAL_SOURCE_REGISTRY.map((s) => s.officialUrl));
    assertUnique(
      'precedent ids',
      ALL_PRECEDENT_LIBRARY_RECORDS.map((r) => r.precedentId),
    );
    assertUnique(
      'pinpoint ids',
      ALL_PRECEDENT_LIBRARY_RECORDS.flatMap((r) => r.pinpoints.map((p) => p.id)),
    );
    assertUnique('notice ids', SAMPLE_STUDY_CHANGE_NOTICES.map((n) => n.noticeId));
    assertUnique('extended phase numbers', EXTENDED_PHASES.map((p) => p.number));
    assertUnique('roadmap group ids', ROADMAP_GROUPS.map((g) => g.id));
  });

  it('academic lesson links resolve to real course/lesson slugs', () => {
    const pairs = new Set(
      ACADEMY_COURSES.flatMap((c) => c.lessons.map((l) => `${c.slug}/${l.slug}`)),
    );
    let links = 0;
    for (const phase of ACADEMIC_STUDY_PHASES) {
      assert.ok(Number.isFinite(phase.sourceWordCount) && phase.sourceWordCount >= 0);
      assert.equal(phase.statusBadge, 'Draft — Legal Verification Pending');
      for (const link of phase.lessonLinks) {
        links += 1;
        assert.ok(pairs.has(`${link.courseSlug}/${link.lessonSlug}`), phase.academicPhase);
      }
    }
    assert.ok(links > 0);
  });
});

describe('infra-dataregistries: URLs, counts and enums stay in bounds', () => {
  it('every URL embedded in scoped data is bounded credential-free https', () => {
    const roots: unknown[] = [
      ACADEMY_COURSES, STATUTE_TRANSITION_TABLE, PUNJAB_COURT_GLOSSARY,
      DRAFTING_TEMPLATES, SAMPLE_JUDGMENTS, OFFICIAL_AUTHORITATIVE_SOURCES,
      ACADEMY_COURSE_METADATA, CRIMINAL_CASE_ROADMAP, EXTENDED_PHASES,
      FOUNDATION_LINKS, LEARNING_BENCH_STEPS, ACADEMIC_STUDY_PHASES,
      MEDIA_ASSET_REGISTRY, INITIAL_SOURCE_REGISTRY,
      ALL_PRECEDENT_LIBRARY_RECORDS, SAMPLE_STUDY_CHANGE_NOTICES,
      getUiStrings('en'), getUiStrings('pa'), getUiStrings('hi'),
    ];
    let urls = 0;
    for (const root of roots) {
      for (const text of walkStrings(root)) {
        assert.equal(/javascript:|data:text\/html/i.test(text), false);
        for (const match of text.matchAll(/https?:\/\/[^\s"'<>)\]]+/g)) {
          urls += 1;
          const raw = match[0].replace(/[.,;]+$/, '');
          assert.ok(raw.length <= 600, `unbounded URL ${raw.slice(0, 80)}`);
          const parsed = new URL(raw);
          assert.equal(parsed.protocol, 'https:', raw);
          assert.equal(parsed.username, '', raw);
          assert.equal(parsed.password, '', raw);
        }
      }
    }
    assert.ok(urls > 100, `expected embedded URLs, saw ${urls}`);
    for (const link of Object.values(FOUNDATION_LINKS)) {
      assert.ok(link && link.href.startsWith('/') && !link.href.startsWith('//'));
    }
    for (const phase of EXTENDED_PHASES) {
      assert.ok(phase.href.startsWith('/') && !phase.href.startsWith('//'));
    }
  });

  it('roadmap ordering and development-roadmap coverage are coherent', () => {
    assert.deepEqual(
      CRIMINAL_CASE_ROADMAP.map((s) => s.orderIndex),
      CRIMINAL_CASE_ROADMAP.map((_, i) => i),
    );
    for (const stage of CRIMINAL_CASE_ROADMAP) {
      assert.equal(stage.id, `stage-${stage.stageCode}`);
      assert.ok(
        ['Pre-Trial & Police', 'Magistrate & Committal', 'Trial & Evidence',
          'Judgment & Remedies'].includes(stage.phaseGroup),
      );
    }
    assert.equal(ROADMAP_PHASE_COUNT, 65);
    assert.deepEqual(
      EXTENDED_PHASES.map((p) => p.number),
      Array.from({ length: 25 }, (_, i) => 41 + i),
    );
    const statuses = new Set([
      'Implemented but unverified', 'Partially implemented', 'Not implemented',
      'Infrastructure only', 'Blocked',
    ]);
    for (const status of [
      ...Object.values(EARLY_PHASE_STATUS),
      ...Object.values(ENGINEERING_PHASE_STATUS),
      ...EXTENDED_PHASES.map((p) => p.status),
    ]) assert.ok(statuses.has(status), status);
    let cursor = 41;
    for (const group of ROADMAP_GROUPS) {
      assert.equal(group.first, cursor);
      assert.ok(group.last >= group.first && group.last <= 65);
      cursor = group.last + 1;
    }
    assert.equal(cursor, 66);
  });

  it('enum-typed data values stay inside their declared unions', () => {
    for (const row of STATUTE_TRANSITION_TABLE) {
      assert.ok(
        ['Substantive (IPC/BNS)', 'Procedural (CrPC/BNSS)', 'Evidentiary (IEA/BSA)']
          .includes(row.category),
      );
      if (row.crosswalkType !== undefined) {
        assert.ok(
          ['equivalent', 'partial_correspondence', 'newly_introduced', 'repealed']
            .includes(row.crosswalkType),
        );
      }
    }
    for (const source of INITIAL_SOURCE_REGISTRY) {
      assert.ok(['primary_official', 'discovery_index'].includes(source.sourceClass));
      assert.ok(
        ['healthy', 'degraded', 'moved', 'offline', 'pending_verification']
          .includes(source.healthStatus),
      );
      assert.ok(['draft', 'active', 'superseded', 'withdrawn'].includes(source.status));
      assert.match(source.verificationDate, /^\d{4}-\d{2}-\d{2}$/);
      if (source.sourceClass === 'discovery_index') {
        assert.match(source.permissions, /discovery|secondary|journalistic/i);
      }
    }
    for (const record of ALL_PRECEDENT_LIBRARY_RECORDS) {
      assert.ok(['draft', 'in_review', 'approved', 'withdrawn'].includes(record.reviewState));
      assert.ok(
        ['binding_reviewed', 'distinguished', 'doubted_pending_review',
          'overruled_reviewed', 'persuasive_hc', 'sample_preview_unverified']
          .includes(record.reviewedBindingStatus),
      );
      assert.match(record.decisionDate, /^\d{4}-\d{2}-\d{2}$/);
      assert.equal(
        new Date(`${record.decisionDate}T00:00:00Z`).toISOString().slice(0, 10),
        record.decisionDate,
      );
    }
    for (const asset of MEDIA_ASSET_REGISTRY) {
      assert.ok(['informative', 'decorative'].includes(asset.classification));
      assert.ok(
        ['ai-generated-original', 'imagined-historical-illustration',
          'contemporary-indian-illustration'].includes(asset.provenanceType),
      );
      assert.equal(
        asset.isImaginedHistorical,
        asset.provenanceType === 'imagined-historical-illustration',
      );
      if (asset.isImaginedHistorical) assert.ok(asset.disclaimerNote);
    }
  });

  it('MCQ answer indexes and drafting placeholders are structurally sound', () => {
    for (const course of ACADEMY_COURSES) {
      assert.ok(Number.isInteger(course.moduleNumber) && course.moduleNumber >= 0);
      for (const lesson of course.lessons) {
        if (lesson.hindiDraft) {
          assert.equal(lesson.hindiDraft.verified, false);
          assert.equal(lesson.hindiDraft.filingReady, false);
        }
        for (const mcq of lesson.mcqs) {
          assert.ok(mcq.options.length >= 2);
          assertUnique(`mcq options ${mcq.id}`, mcq.options);
          assert.ok(
            Number.isInteger(mcq.correctIndex) &&
              mcq.correctIndex >= 0 && mcq.correctIndex < mcq.options.length,
            mcq.id,
          );
        }
      }
    }
    for (const template of DRAFTING_TEMPLATES) {
      assert.match(template.specimenLabel ?? '', /FICTIONAL EDUCATIONAL SPECIMEN/);
      const keys = template.fields.map((f) => f.key);
      assertUnique(`template field keys ${template.id}`, keys);
      const used = [...template.templateBody.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
      assert.deepEqual([...new Set(used)].sort(), [...keys].sort(), template.id);
    }
  });
});

describe('infra-dataregistries: sample / verified-claim honesty (Level A 0)', () => {
  it('sample records keep isSample and [Sample Citation] markers', () => {
    for (const judgment of SAMPLE_JUDGMENTS) {
      assert.equal(judgment.isSample, true);
      assert.ok(judgment.citation.includes('[Sample Citation'));
    }
    for (const record of SAMPLE_PRECEDENT_RECORDS) {
      assert.equal(record.isSample, true);
      assert.ok(record.title.includes('[Sample Citation'), record.precedentId);
      assert.equal(record.reviewedBindingStatus, 'sample_preview_unverified');
    }
    // Non-sample draft records must not borrow the sample marker, and must
    // stay draft + unverified-binding while Level A is 0.
    for (const record of DRAFT_UNVERIFIED_PRECEDENT_RECORDS) {
      assert.equal(record.isSample, false);
      assert.equal(record.title.includes('[Sample Citation'), false);
      assert.equal(record.reviewState, 'draft', record.precedentId);
      assert.equal(record.reviewedBindingStatus, 'sample_preview_unverified');
      assert.ok(record.officialUrl?.startsWith('https://api.sci.gov.in/'));
    }
    for (const record of ALL_PRECEDENT_LIBRARY_RECORDS) {
      assert.notEqual(record.reviewedBindingStatus, 'binding_reviewed');
    }
  });

  it('precedent-data source makes no verified-official claim for draft records', () => {
    const source = readFileSync(
      join(process.cwd(), 'lib/phase07/precedent-data.ts'),
      'utf8',
    );
    assert.equal(/verified official/i.test(source), false);
    assert.equal(/cross-verified/i.test(source), false);
  });
});

describe('infra-dataregistries: ui-strings EN/PA/HI parity', () => {
  it('flat key sets, types and placeholders match across languages', () => {
    const flat = (value: unknown, prefix = '', out = new Map<string, unknown>()) => {
      if (value && typeof value === 'object') {
        for (const [key, nested] of Object.entries(value)) {
          flat(nested, prefix ? `${prefix}.${key}` : key, out);
        }
      } else {
        out.set(prefix, value);
      }
      return out;
    };
    const en = flat(getUiStrings('en'));
    for (const mode of ['pa', 'hi'] as const) {
      const other = flat(getUiStrings(mode));
      assert.deepEqual([...other.keys()].sort(), [...en.keys()].sort(), mode);
      for (const [key, value] of en) {
        assert.equal(typeof other.get(key), typeof value, `${mode} ${key}`);
        if (typeof value === 'string') {
          assert.ok(value.trim().length > 0, `en ${key} empty`);
          assert.ok(String(other.get(key)).trim().length > 0, `${mode} ${key} empty`);
          const placeholders = (s: string) =>
            [...s.matchAll(/\{[^}]+\}/g)].map((m) => m[0]).sort();
          assert.deepEqual(
            placeholders(String(other.get(key))),
            placeholders(value),
            `${mode} ${key} placeholders`,
          );
        }
      }
    }
    assert.ok(en.size > 500);
  });
});

describe('infra-dataregistries: media registry matches the files on disk', () => {
  it('registered width/height/aspectRatio equal the actual JPEG frame', () => {
    for (const asset of MEDIA_ASSET_REGISTRY) {
      assert.ok(asset.publicPath.endsWith(`/${asset.filename}`), asset.assetId);
      assert.equal(asset.format, 'JPEG', asset.assetId);
      const actual = jpegDimensions(join(process.cwd(), asset.publicPath.replace(/^\//, '')));
      assert.equal(asset.width, actual.width, `${asset.assetId} width`);
      assert.equal(asset.height, actual.height, `${asset.assetId} height`);
      const divisor = gcd(actual.width, actual.height);
      assert.equal(
        asset.aspectRatio,
        `${actual.width / divisor}:${actual.height / divisor}`,
        `${asset.assetId} aspectRatio`,
      );
    }
  });
});
