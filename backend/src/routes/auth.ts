// ═══════════════════════════════════════════════════════════════
// AUTH ROUTES — Registration, Login, Session
// ═══════════════════════════════════════════════════════════════

import { FastifyPluginAsync } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().min(2),
  networkName: z.string().min(2),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

export const authRoutes: FastifyPluginAsync = async (app) => {
  // ─── Register ──────────────────────────────────────────────
  app.post('/register', async (request, reply) => {
    const body = registerSchema.parse(request.body);

    const existing = await app.prisma.user.findUnique({ where: { email: body.email } });
    if (existing) return reply.status(409).send({ error: 'Email already exists' });

    const hashedPassword = await bcrypt.hash(body.password, 12);

    const user = await app.prisma.user.create({
      data: {
        email: body.email,
        password: hashedPassword,
        name: body.name,
        network: {
          create: {
            name: body.networkName,
            slug: body.networkName.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, ''),
          },
        },
      },
      include: { network: true },
    });

    const token = app.jwt.sign({ id: user.id, role: user.role });

    return reply.status(201).send({
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
      network: user.network,
      token,
    });
  });

  // ─── Login ─────────────────────────────────────────────────
  app.post('/login', async (request, reply) => {
    const body = loginSchema.parse(request.body);

    const user = await app.prisma.user.findUnique({
      where: { email: body.email },
      include: { network: true },
    });

    if (!user || !(await bcrypt.compare(body.password, user.password))) {
      return reply.status(401).send({ error: 'Invalid credentials' });
    }

    const token = app.jwt.sign({ id: user.id, role: user.role });

    return {
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
      network: user.network,
      token,
    };
  });

  // ─── Me ────────────────────────────────────────────────────
  app.get('/me', {
    preHandler: [app.authenticate],
  }, async (request) => {
    const { id } = request.user as { id: string };
    const user = await app.prisma.user.findUnique({
      where: { id },
      include: { network: true },
    });
    if (!user) throw new Error('User not found');
    return { id: user.id, email: user.email, name: user.name, role: user.role, network: user.network };
  });
};
