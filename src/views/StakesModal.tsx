import { Flame, RotateCcw, Shield, Trophy, Volume2, VolumeX } from 'lucide-react';
import { useState } from 'react';
import type { LevelInfo, MomentumState, StreakSummary } from '../momentum';
import { Modal } from '../ui';

const TARGET_PRESETS = [60, 75, 80, 90, 100] as const;

export function StakesModal({
  momentum,
  level,
  streak,
  onUpdate,
  onResetMomentum,
  onClose,
}: {
  momentum: MomentumState;
  level: LevelInfo;
  streak: StreakSummary;
  onUpdate: (patch: Partial<Pick<MomentumState, 'dailyTargetPct' | 'stakeReward' | 'stakePenalty' | 'soundEnabled'>>) => void;
  onResetMomentum: () => void;
  onClose: () => void;
}) {
  const [targetPct, setTargetPct] = useState(momentum.dailyTargetPct);
  const [reward, setReward] = useState(momentum.stakeReward);
  const [penalty, setPenalty] = useState(momentum.stakePenalty);
  const [soundEnabled, setSoundEnabled] = useState(momentum.soundEnabled);

  function save() {
    onUpdate({
      dailyTargetPct: targetPct,
      stakeReward: reward.trim().slice(0, 120),
      stakePenalty: penalty.trim().slice(0, 120),
      soundEnabled,
    });
    onClose();
  }

  return (
    <Modal
      title="Stakes & rewards"
      onClose={onClose}
      footer={
        <div className="modal-actions">
          <button
            type="button"
            className="button button-danger"
            onClick={() => {
              if (window.confirm('Reset your XP, streak history, and shields on this device?')) {
                onResetMomentum();
                onClose();
              }
            }}
          >
            <RotateCcw aria-hidden="true" /> Reset stats
          </button>
          <span className="modal-actions-spacer" />
          <button type="button" className="button button-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="button button-primary" onClick={save}>
            Save stakes
          </button>
        </div>
      }
    >
      <div className="stakes-modal">
        <div className="stakes-stats-row">
          <div className="stakes-stat-tile">
            <Trophy className="is-gold" aria-hidden="true" />
            <strong>Level {level.level}</strong>
            <span>{level.currentXp} / {level.nextLevelXp} XP</span>
          </div>
          <div className="stakes-stat-tile">
            <Flame className="is-streak" aria-hidden="true" />
            <strong>{streak.current}d streak</strong>
            <span>Best {streak.best}d</span>
          </div>
          <div className="stakes-stat-tile">
            <Shield className="is-accent" aria-hidden="true" />
            <strong>{momentum.shields} / {momentum.maxShields}</strong>
            <span>Shields left</span>
          </div>
        </div>

        <section className="editor-card">
          <span className="field-label">Daily target to protect your streak</span>
          <div className="preset-grid">
            {TARGET_PRESETS.map((pct) => (
              <button
                key={pct}
                type="button"
                className={`chip-button${targetPct === pct ? ' is-selected' : ''}`}
                onClick={() => setTargetPct(pct)}
              >
                {pct}%
              </button>
            ))}
          </div>
          <p className="settings-note">
            Hit {targetPct}% before midnight to extend your streak. Missing a day costs 1 shield; hitting 100% earns a shield back and +100 bonus XP.
          </p>
        </section>

        <label className="field">
          <span className="field-label">If I finish today (reward)</span>
          <input
            className="field-input"
            value={reward}
            maxLength={120}
            placeholder="e.g. Guilt-free evening episode or treat"
            onChange={(event) => setReward(event.target.value)}
          />
        </label>

        <label className="field">
          <span className="field-label">If I miss today (stake)</span>
          <input
            className="field-input"
            value={penalty}
            maxLength={120}
            placeholder="e.g. Lose 1 shield + no morning scrolling tomorrow"
            onChange={(event) => setPenalty(event.target.value)}
          />
        </label>

        <button
          type="button"
          className={`sound-setting-row${soundEnabled ? ' is-on' : ''}`}
          aria-pressed={soundEnabled}
          onClick={() => setSoundEnabled((prev) => !prev)}
        >
          {soundEnabled ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
          <span>
            <strong>Completion chimes</strong>
            <small>{soundEnabled ? 'Rising marimba chord plays on combos & clears' : 'Muted'}</small>
          </span>
        </button>
      </div>
    </Modal>
  );
}
