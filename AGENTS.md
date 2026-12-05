# Somewhere Together — Project Instructions

## 1. Project Overview

Build a website called Somewhere Together.

Tagline: Even miles apart, we grow together.

The website is a shared virtual world for two friends who live far apart. They can grow plants, take care of a pet, exchange digital letters and gifts, and collect shared memories.

The core idea is to help two people build something together instead of simply chatting.

## 2. Technology Stack

- Frontend: React + Vite
- Language: JavaScript
- Styling: CSS
- Routing: React Router
- Backend: Supabase
- Database: Supabase PostgreSQL
- Authentication: Supabase Auth
- Image storage: Supabase Storage
- Deployment: Vercel

Do not introduce unnecessary frameworks or dependencies.

Confirmed decisions:
- Do **not** add Framer Motion for V1. Implement animations with CSS first. Only re-evaluate a third-party animation library later if CSS genuinely cannot achieve a specific effect, and ask the user before adding it.
- The backend is **Supabase**. The spelling "Superbase" in `PRD.docx` is a typo and must never be copied into code, configuration or documentation.

`PRD.docx` in the project root is the authoritative source for product requirements and acceptance criteria. This file governs AI collaboration rules and the development process; where the two overlap, the PRD's detailed requirements win.

## 3. Visual Design

The entire website must follow a Cute Modern Pixel Art style.

Design characteristics:
- Cute, polished and cozy pixel art.
- Soft and rounded visual elements.
- Sage green and cream white as primary colors.
- Pastel pink, sky blue and butter yellow as accent colors.
- Pixel flowers, plants, pets, envelopes and gift boxes.
- Gentle animations and interactive feedback.
- Modern and clean web layout combined with pixel game scenery.

Avoid:
- Harsh saturated colors.
- Generic corporate dashboard designs.
- Inconsistent visual styles.
- Excessive visual clutter.

## 4. Main Pages

The website has six main pages:

1. Home — Our Little World
   - User avatars and nicknames.
   - Days spent together.
   - Shared pixel garden.
   - Shared pet.
   - Latest letters and unopened gifts.
   - Recent activities.

2. Garden — Our Garden
   - Shared plant.
   - Watering and fertilizing.
   - Plant growth stages.
   - Care history.
   - Plant-related messages.

3. Our Pet — Our Little Friend
   - Shared pet.
   - Feeding, playing and petting.
   - Happiness, energy and hunger.
   - Pet decorations and growth records.

4. Letters — Our Mailbox
   - Write and receive letters.
   - Different stationery styles.
   - Stickers.
   - Letter history.
   - Scheduled delivery.

5. Gifts — Surprise Gifts
   - Choose a gift box.
   - Select a digital gift.
   - Write a personal message.
   - Schedule an opening date.
   - Gift-opening animation.

6. Memories — Our Memories
   - Create shared memories.
   - Upload photos.
   - Add titles, dates and descriptions.
   - Save special letters and gifts.
   - View shared activity history.

## 5. Two-Person Shared World

Each World can have at most two members.

Users must be able to:
- Register and log in.
- Create a shared World.
- Invite another user using an invitation code or link.
- Join an existing World.
- Share plants, pets, letters, gifts and memories.

Both users must eventually see synchronized data.

## 6. Development Principles

- Build the frontend first, then integrate the backend.
- Implement features incrementally.
- Keep components reusable and code organized.
- Use clear and meaningful filenames.
- Make the website responsive on desktop and mobile.
- Important data must persist after refreshing the page.
- Protect private user data with Supabase Row Level Security.
- Only the two members of a World can access its shared data.
- Do not let plants die or pets become sick because users are inactive.
- Avoid unnecessary complexity.

## 7. Development Workflow

Follow this order:

Phase 1: Set up the React + Vite project and build the frontend.

Phase 2: Implement all six pages and navigation.

Phase 3: Add pixel art visuals, animations and basic interactions.

Phase 4: Integrate Supabase authentication and shared World functionality.

Phase 5: Implement plant, pet, letter, gift and memory data persistence and synchronization.

Phase 6: Test, polish and prepare for deployment.

These six phases are the **confirmed execution order**. The five-phase plan in `PRD.docx` (section 7) is superseded for scheduling purposes, but its feature requirements and acceptance criteria still apply. Do not skip ahead to a later phase without the user's approval.

## 8. Important Instructions for the AI Developer

- Always inspect existing files before modifying them.
- Do not overwrite working code without a reason.
- Do not generate the entire project in one step.
- Follow the user's instructions one step at a time.
- Explain important changes in Chinese.
- Keep the code beginner-friendly and easy to understand.
- Do not add unrelated features without asking.
- If a requirement is unclear, ask before making major design decisions.

For now, only create this AGENTS.md file. Do not initialize the React project or create any other files yet.

## 9. Confirmed Project Decisions (Source of Truth)

These decisions have been confirmed by the user. Follow them unless the user explicitly changes them.

1. **Animations** — Do not use Framer Motion in V1. Implement animations and transitions with CSS. Revisit a third-party animation library only if a concrete effect cannot reasonably be done in CSS, and ask the user first.
2. **Execution order** — The six phases in section 7 are the confirmed development order. Do not start Supabase integration before the frontend phases are reviewed and approved by the user.
3. **Document authority** — `PRD.docx` (project root) is the authoritative source for product requirements and acceptance criteria. This `AGENTS.md` is the authority for AI collaboration rules and the development process. When a feature's expected behavior is unclear, consult `PRD.docx` before making design decisions.
4. **Feature detail level** — Implement features at the level of detail defined in `PRD.docx`, including:
   - the nine database tables: `profiles`, `worlds`, `world_members`, `plants`, `pets`, `letters`, `gifts`, `memories`, `activities`;
   - the four in-app notifications: new letter received, new gift received, a gift is ready to open, partner completed an interaction;
   - logout, in addition to register and login, plus user nickname and avatar;
   - the 13 V1.0 acceptance criteria listed in `PRD.docx` section 8.
5. **Naming** — The backend service is **Supabase**. The spelling "Superbase" in `PRD.docx` section 6.2 is a typo; never use that spelling in code, configuration, comments or documentation.
6. **Protected file** — Never modify `PRD.docx` unless the user explicitly asks. Read it whenever a requirement is unclear.
7. **Scope of the section 8 restriction** — The instruction "only create this AGENTS.md file" applied to the initial documentation step only. Phase 1 begins when the user asks for it.
