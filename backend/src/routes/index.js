import { Router } from 'express';
import health from './health.js';
import auth from './auth.js';
import documents from './documents.js';
import teamups from './teamups.js';
import groups from './groups.js';
import profiles from './profiles.js';
import posts from './posts.js';
import feed from './feed.js';
import follows from './follows.js';
import users from './users.js';
import study from './study.js';
import badges from './badges.js';
import notifications from './notifications.js';
import messages from './messages.js';
import admin from './admin.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { supabaseAdmin } from '../lib/supabase.js';
import { signAvatar } from '../lib/avatar.js';
import { stub } from './_stub.js';

const r = Router();

// Công khai
r.use('/health', health);
r.use('/auth', auth);

// Từ đây trở xuống mọi API đều cần JWT hợp lệ (NFR-03)
r.use(requireAuth);

r.get('/me', async (req, res, next) => {
  try {
    res.json({ id: req.user.id, email: req.user.email, profile: await signAvatar(supabaseAdmin(), req.profile) });
  } catch (e) {
    next(e);
  }
});

// Mỗi module do một thành viên phụ trách (SRS 12.2). Thay stub bằng router thật.
r.use('/profiles',      profiles);
r.use('/posts',         posts);
r.use('/feed',          feed);
r.use('/follows',       follows);
r.use('/users',         users);
r.use('/notifications', notifications);
r.use('/messages',      messages);
r.use('/groups',        groups);
r.use('/teamups',       teamups);
r.use('/documents',     documents);
r.use('/badges',        badges);
r.use('/study',         study);
r.use('/study',         stub('Góc học tập',      'FR-STU-08..09',  'Minh Trọng'));
r.use('/admin',         requireRole('admin'), admin);

export default r;
