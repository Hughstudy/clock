# 语言丰富度：学习资料与PRD的连接

> [返回文档地图](README.md) · [独立学习目录](../learning/README.md) · [伙伴语言学习地图](../learning/companion-language/README.md)

用户于2026-11-23要求将学习和经验单独保存，便于开发继续借鉴。原研究全文已移至[01-foundations.md](../learning/companion-language/01-foundations.md)；该文包含首轮十项来源、咨询示范拆解、260句工作稿的复盘、两个月概率模型及20条候选。这里保留产品决定与实现状态，避免PRD再次变成资料堆。

## 研究怎样回到产品

| 已有方向 | 当前规格／实现入口 | 仍需要什么证据 |
| --- | --- | --- |
| 至少200条真实可用素材，重点投入开始专注与休息 | [语气规则](08-voice.md)、[使用场景](21-language-scenes.md)、[当前句库](09-encouragement.md) | 已重审并采用239句；具体分配和全文见09，长期喜爱度仍需实际试用 |
| 普通回应、具体偏好、短故事与较长阅读共存 | [创作经验手册](../learning/companion-language/05-writing-playbook.md) | 按真实入口合读，核对是否有新意思、自然、耐看 |
| 关心有依据，角色有自己的内容 | [已确认性格](10-character.md)、[人物框架](20-character-framework.md) | 不推断未表达的心理；不能把咨询示范的提问链搬成开始步骤 |
| 每次打开直接随机 | [当前选句规则](08-voice.md#language-selection) | 不改回轮播／洗牌袋；检查合法池、重复与可见性 |
| 素材丰富，专注过程安静 | [Focus退让](02-features.md#focus-step-aside)、[认知可及性来源](../learning/companion-language/01-foundations.md) | 长故事放在既有主动阅读入口；自动句保持轻巧，不增加中途插话 |

**展示分配（2026-12-02）。** 合法且实际保存成功的专注开始，STA可绕过此前自动话的30秒间隔；进入招呼、前一段开始或收尾不再仅因间隔挡住新段STA。节点话开关、专注页可见且未遮挡、无主动阅读、事件／会话去重、条件过滤与随机不相邻重复仍适用，不是每次点击必说。实际展示STA后仍更新共享间隔，随后的END／ZER／BRK／RET继续30秒降噪，不排队补播。完整规则见[E.2](08-voice.md#language-selection)；[改稿复盘](../learning/companion-language/07-catalog-rewrite.md)保留此前观察。

## 当前发布边界

用户随后授权回到文案库直接改写和删除不适合原文。本轮采用239句，节点版本`companion-moments-v3`、主动版本`companion-voice-v4`，并接入真实时段／会话目标时长／活动条件过滤。当前原文以09及运行资源为准，旧收藏保存原文，随机方式和故事收集规则保持；成功开始的STA采用上面的间隔例外，不改句库正文、计时或存储。学习样句只有明确进入09与资源后才算采用；工程测试不代表已经验证用户偏好或长期效果。句库重写的检查和部署范围见[对应验证](../verification/companion-copy-rewrite.md)。

新增来源、反证、原创练习与后续学习方法请从[学习地图](../learning/companion-language/README.md)查阅；正式产品规则只在08、10、20、21等对应模块维护。
