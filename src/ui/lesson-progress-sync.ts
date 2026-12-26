/**
 * Loaded on a lesson page only when this browser last had a signed-in learner.
 * Guests never download Firebase from a lesson page.
 */

import { syncAccountCourseProgress } from '../services/course-progress-sync.js';

void syncAccountCourseProgress();
