/**
 * 演示数据（临时）。
 *
 * 仅用于 Phase 3 的前端展示，刷新页面即重置；
 * 字段命名与 PRD 中的数据库表（profiles / worlds / plants / pets /
 * letters / gifts / activities）保持一致，Phase 3.3 会把它接入
 * WorldContext，Phase 5 再替换为 Supabase 的真实数据。
 */

export const demoWorld = {
  id: 'world-demo',
  createdAt: '2026-08-01T10:00:00+08:00',
  daysTogether: 128,

  members: [
    { id: 'm1', name: 'Momo', avatar: 'momo', role: 'creator' },
    { id: 'm2', name: 'Yiyi', avatar: 'yiyi', role: 'guest' },
  ],

  plant: {
    id: 'plant-1',
    nickname: '小芽',
    stage: 'bloom',
    carePoints: 12,
    lastWateredAt: '2026-12-04T18:20:00+08:00',
  },

  pet: {
    id: 'pet-1',
    name: '团子',
    species: 'cat',
    stage: 'young',
    mood: 'happy',
    stats: { happiness: 82, energy: 64, hunger: 28 },
  },

  letters:   [
    {
      "id": "letter-1",
      "fromId": "m2",
      "toId": "m1",
      "title": "今天的云很像你",
      "preview": "窗外的云慢慢飘过去，忽然就想起你上次说的那句话。",
      "body": "窗外的云慢慢飘过去，忽然就想起你上次说的那句话：等我们见面的时候，要一起去看一次海。\n\n今天给花浇了水，团子趴在窗边看了一会儿云。你那边天气好吗？",
      "sentAt": "2026-12-02T21:10:00+08:00",
      "readAt": null,
      "stationery": "cream",
      "sticker": "heart"
    },
    {
      "id": "letter-2",
      "fromId": "m1",
      "toId": "m2",
      "title": "路过花店的时候",
      "preview": "看到一盆和你很像的小花，忍住了没买，想等你一起挑。",
      "body": "今天下班路过花店，看到一盆小小的花，叶子圆圆的，很像你。\n我站在那里看了很久，最后还是忍住了——想等你一起挑。\n\n小芽今天开得特别好，替你多看了它两眼。",
      "sentAt": "2026-12-01T19:40:00+08:00",
      "readAt": "2026-12-01T22:05:00+08:00",
      "stationery": "sky",
      "sticker": "flower"
    },
    {
      "id": "letter-3",
      "fromId": "m2",
      "toId": "m1",
      "title": "下雨天的计划",
      "preview": "这边下雨了，适合什么都不做，只写一封信给你。",
      "body": "这边下雨了，一整天都没有出门。\n泡了热茶，把窗户开了一条缝，听雨声。\n\n这种天气适合什么都不做，就写一封信给你。等雨停了，我去给团子添一点猫粮。",
      "sentAt": "2026-11-29T16:20:00+08:00",
      "readAt": null,
      "stationery": "pink",
      "sticker": "star"
    }
  ],

  gifts:   [
    {
      "id": "gift-1",
      "fromId": "m1",
      "toId": "m2",
      "title": "一盒星星",
      "item": "star",
      "box": "butter",
      "message": "等一个特别的日子再打开。",
      "opensAt": "2026-12-05T20:00:00+08:00",
      "openedAt": null
    },
    {
      "id": "gift-2",
      "fromId": "m2",
      "toId": "m1",
      "title": "一小盆勇气",
      "item": "flower",
      "box": "pink",
      "message": "最近辛苦啦，送你一小盆勇气。等你打开的时候，它应该已经开花了。",
      "opensAt": "2026-12-03T20:00:00+08:00",
      "openedAt": null
    },
    {
      "id": "gift-3",
      "fromId": "m2",
      "toId": "m1",
      "title": "去年冬天的照片",
      "item": "heart",
      "box": "sky",
      "message": "翻到一张去年冬天的照片，想起那天的雪。",
      "opensAt": "2026-11-20T20:00:00+08:00",
      "openedAt": "2026-11-20T21:05:00+08:00"
    }
  ],

  memories:   [
    {
      "id": "mem-2",
      "title": "小芽第一次开花",
      "content": "早上浇水的时候，突然发现它开了一朵小花。粉色的，很小，但特别认真。我盯着看了很久，第一反应是想告诉你。",
      "date": "2026-11-30",
      "category": "garden",
      "authorId": "m1"
    },
    {
      "id": "mem-1",
      "title": "第一封跨城的信",
      "content": "第一次用这个小信箱给你写信。写的时候删删改改，最后只留下很普通的一句话，但按下寄出的时候还是很开心。",
      "date": "2026-12-02",
      "category": "letter",
      "authorId": "m2"
    },
    {
      "id": "mem-3",
      "title": "团子学会了自己开窗",
      "content": "它踩在窗台上，用脑袋把窗缝顶开，然后回头看我一眼，好像在邀功。我拍了照片，但好像只有我这边能看到。",
      "date": "2026-11-27",
      "category": "pet",
      "authorId": "m2"
    },
    {
      "id": "mem-4",
      "title": "拆开那份星星礼物",
      "content": "等到开启的那天，盒子里是一颗小星星。留言只有一句「给你留一点光」。那天晚上我一直没关灯。",
      "date": "2026-11-20",
      "category": "gift",
      "authorId": "m1"
    },
    {
      "id": "mem-5",
      "title": "一起看完了同一部电影",
      "content": "约好同一时间按下播放键，中途谁也没发消息。结束后同时发来一句「你哭了吗」，然后都笑了。",
      "date": "2026-11-15",
      "category": "daily",
      "authorId": "m1"
    }
  ],

  activities: [
    {
      id: 'act-1',
      type: 'water',
      actorId: 'm1',
      target: 'plant',
      createdAt: '2026-12-04T18:20:00+08:00',
    },
    {
      id: 'act-2',
      type: 'feed',
      actorId: 'm2',
      target: 'pet',
      createdAt: '2026-12-03T12:05:00+08:00',
    },
    {
      id: 'act-3',
      type: 'letter',
      actorId: 'm2',
      target: 'm1',
      createdAt: '2026-12-02T21:10:00+08:00',
    },
    {
      id: 'act-4',
      type: 'fertilize',
      actorId: 'm2',
      target: 'plant',
      createdAt: '2026-11-30T09:15:00+08:00',
    },
    {
      id: 'act-5',
      type: 'water',
      actorId: 'm2',
      target: 'plant',
      createdAt: '2026-11-28T19:40:00+08:00',
    },
    {
      id: 'act-6',
      type: 'play',
      actorId: 'm1',
      target: 'pet',
      createdAt: '2026-11-29T20:10:00+08:00',
    },
    {
      id: 'act-7',
      type: 'pet',
      actorId: 'm2',
      target: 'pet',
      createdAt: '2026-11-27T21:30:00+08:00',
    },
  ],
}

export default demoWorld
