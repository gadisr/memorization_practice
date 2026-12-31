/**
 * Encouragement from the learner's own history. It makes no claim about other learners:
 * the API marks population comparisons as unavailable.
 */

import type { UserStats } from './stats-calculator.js';

export function buildEncouragementMessages(userStats: UserStats): string[] {
  const { currentStreak, daysSinceLastSession, totalSessions } = userStats;
  const messages: string[] = [];

  if (currentStreak >= 7) {
    messages.push(`🔥 Amazing! ${currentStreak} day streak!`);
  } else if (currentStreak >= 3) {
    messages.push(`✨ Great streak! ${currentStreak} days in a row!`);
  } else if (currentStreak > 0) {
    messages.push(`👍 ${currentStreak} day streak! Keep it up!`);
  } else if (daysSinceLastSession > 3) {
    messages.push(`🎯 Welcome back! Let's get back to training!`);
  } else if (daysSinceLastSession > 0) {
    messages.push(`📅 It's been ${daysSinceLastSession} days since your last session. Time to practice!`);
  }

  if (totalSessions === 0) {
    messages.push(`🚀 Ready to start your BLD training journey?`);
  } else if (totalSessions < 5) {
    messages.push(`💪 You're just getting started! Keep practicing.`);
  } else {
    messages.push(`🌟 You've saved ${totalSessions} practice sessions.`);
  }

  return messages;
}
