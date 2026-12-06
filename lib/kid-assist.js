'use strict';

const DEFAULT_REFERENCE_SPEED_MPH = 45;
const MIN_REFERENCE_SPEED_MPH = 10;
const MAX_REFERENCE_SPEED_MPH = 150;
const TARGET_CARRY_SHARE = 0.95;
const MAX_SHOT_SPEED_MPH = 250;
const SEARCH_STEPS = 12;

function normalizeReferenceSpeedMph(value) {
  if ((typeof value !== 'number' && typeof value !== 'string') || (typeof value === 'string' && !value.trim())) {
    return DEFAULT_REFERENCE_SPEED_MPH;
  }
  const speed = Number(value);
  if (!Number.isFinite(speed)) return DEFAULT_REFERENCE_SPEED_MPH;
  return Math.max(MIN_REFERENCE_SPEED_MPH, Math.min(MAX_REFERENCE_SPEED_MPH, Math.round(speed)));
}

function applyKidAssist(launch, targetYd, inputSpeedMph, carryAtSpeed, referenceSpeedMph = DEFAULT_REFERENCE_SPEED_MPH) {
  if (!launch || !(Number.isFinite(targetYd) && targetYd > 0) ||
      !(Number.isFinite(inputSpeedMph) && inputSpeedMph > 0) || typeof carryAtSpeed !== 'function') {
    return { launch, applied: null };
  }

  const reference = normalizeReferenceSpeedMph(referenceSpeedMph);
  const targetCarryYd = targetYd * TARGET_CARRY_SHARE * inputSpeedMph / reference;
  const maxCarryYd = carryAtSpeed(MAX_SHOT_SPEED_MPH);
  if (!Number.isFinite(maxCarryYd) || maxCarryYd < 0) throw new Error('Kid Assist could not determine the maximum carry');

  let low = 0, high = MAX_SHOT_SPEED_MPH;
  if (maxCarryYd >= targetCarryYd) {
    for (let i = 0; i < SEARCH_STEPS; i++) {
      const speedMph = (low + high) / 2;
      const carryYd = carryAtSpeed(speedMph);
      if (!Number.isFinite(carryYd) || carryYd < 0) throw new Error('Kid Assist could not determine the shot carry');
      if (carryYd < targetCarryYd) low = speedMph;
      else high = speedMph;
    }
  }

  const speedMph = maxCarryYd < targetCarryYd ? MAX_SHOT_SPEED_MPH : high;
  return {
    launch: { ...launch, speedMph },
    applied: {
      targetCarryYd,
      speedMph,
      speedScale: speedMph / launch.speedMph,
      capped: maxCarryYd < targetCarryYd,
      referenceSpeedMph: reference,
    },
  };
}

module.exports = {
  DEFAULT_REFERENCE_SPEED_MPH,
  MIN_REFERENCE_SPEED_MPH,
  MAX_REFERENCE_SPEED_MPH,
  TARGET_CARRY_SHARE,
  MAX_SHOT_SPEED_MPH,
  normalizeReferenceSpeedMph,
  applyKidAssist,
};
