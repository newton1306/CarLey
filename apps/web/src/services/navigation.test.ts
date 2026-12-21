import { describe, expect, it } from 'vitest';
import { formatDistance, formatDuration, formatManeuverInstruction } from './navigation';

describe('navigation formatting', () => {
  it('formats distances and durations in TH and EN', () => {
    expect(formatDistance(244, 'th')).toBe('240 ม.');
    expect(formatDistance(1850, 'th')).toBe('1.9 กม.');
    expect(formatDistance(1850, 'en')).toBe('1.9 km');
    expect(formatDuration(4500, 'th')).toBe('1 ชม. 15 นาที');
    expect(formatDuration(900, 'en')).toBe('15 min');
  });

  it('formats Thai and English maneuver instructions', () => {
    expect(formatManeuverInstruction('turn', 'left', 'ถนนสุขุมวิท', 'th')).toBe(
      'เลี้ยวซ้าย เข้าสู่ ถนนสุขุมวิท'
    );
    expect(formatManeuverInstruction('roundabout', undefined, 'Rama 9', 'en')).toBe(
      'Enter roundabout onto Rama 9'
    );
    expect(formatManeuverInstruction('arrive', undefined, '', 'th')).toBe(
      'ถึงจุดหมายปลายทางแล้ว'
    );
  });
});
