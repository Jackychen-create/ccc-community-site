// 後台：Discord 頻道整理、聖誕佈置（只有主要管理員）
// GET  /api/admin/discord-season                 預覽：整理會改哪些名字、搬哪些頻道；聖誕佈置開了沒
// POST /api/admin/discord-season { action: "tidy" }    整理（永久；改之前的名字存起來）
// POST /api/admin/discord-season { action: "xmas" }    聖誕佈置（活動分類、分類小圖、研究員聖誕紅）
// POST /api/admin/discord-season { action: "art" }     伺服器頭像、橫幅換聖誕版（原本的圖先存起來）
// POST /api/admin/discord-season { action: "revert" }  聖誕佈置改回去（12/27 排程也會自動做）
import { requireAdmin, readBody, route, discordConfigured, getDiscordSettings } from "../lib/index.js";
import { seasonPreview, applyTidy, applyXmas, revertXmas, applyArt } from "../lib/discord-season.js";

export default route({
  async GET(req, res) {
    if (!(await requireAdmin(req, res))) return;
    const s = await getDiscordSettings();
    if (!discordConfigured() || !s.guildId) return res.status(409).json({ error: "Discord 機器人還沒設定" });
    return res.status(200).json(await seasonPreview(s.guildId));
  },
  async POST(req, res) {
    if (!(await requireAdmin(req, res))) return;
    const s = await getDiscordSettings();
    if (!discordConfigured() || !s.guildId) return res.status(409).json({ error: "Discord 機器人還沒設定" });
    const { action } = readBody(req);
    let result;
    if (action === "tidy") result = await applyTidy(s.guildId);
    else if (action === "xmas") result = await applyXmas(s.guildId, { labRoleId: s.roleId });
    else if (action === "art") result = await applyArt(s.guildId);
    else if (action === "revert") result = await revertXmas(s.guildId);
    else return res.status(400).json({ error: "不認得的操作" });
    return res.status(200).json({ result, preview: await seasonPreview(s.guildId) });
  },
});
