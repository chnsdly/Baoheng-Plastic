# 宝恒官网第一批整改验收

适用基线为 `c11aeb50`。以下操作独立于网站发布。默认沿用现有 D1 表，不启用新的数据库字段。

## 本地回归

在仓库根目录使用 Hugo Extended、Python 3.10+、Node 24 和 Playwright。浏览器测试从本地构建读取页面，并拦截外部请求。数据库测试使用内存 SQLite 和模拟通知服务。两个输出目录都应使用全新的路径。

```powershell
$dir = Join-Path $env:TEMP ("bh-qa-" + [guid]::NewGuid())
$env:BROWSER_CHANNEL = "chrome"
hugo --environment production --printPathWarnings --destination "$dir/plain"
python scripts/check_catalog.py "$dir/plain"
hugo --environment production --minify --printPathWarnings --destination "$dir/release"
python scripts/check_localized_content.py "$dir/release"
node scripts/test_load_search.cjs "$dir/release"
node scripts/test_inquiry_pages.cjs "$dir/release"
node scripts/test_leads.mjs
```

本批每种语言有 44 款托盘。动载至少 1 吨应返回 20 款，架载至少 1 吨为 9 款，架载至少 2 吨为 0 款。英文动载的三种写法应得到相同的型号集合。只输入重量时应提示选择载荷类型。商品目录变化后，先核实规格再更新数量断言。660L 垃圾桶的尺寸缺失待产品资料确认。

## 实际收单验收

先在独立预览环境接测试库、测试工作流和内部收件人。只有获准后才发布、向生产系统提交标记清晰的测试单或补发通知。避免使用真实客户资料，测试记录从销售统计中单独排除。

| 环节 | 操作与通过条件 |
|---|---|
| 选择型号 | 手机打开韩语选型页，点击首屏按钮后能看见表单。英文从带测试活动参数的文章进入 1210 川字托盘详情，核对型号和数量后询价。 |
| 入库 | 在留言中写入本次唯一测试编号。使用内部测试邮箱，经真实 Turnstile 提交一次。按编号与时间核实 D1 只有一条对应记录，留言、数量和型号完整。有扩展列时还需核对语言、文章路径和活动参数。 |
| 销售收到 | 核对同一单的 n8n 执行记录、EspoCRM 线索及销售通知。分别记录时间和结果。感谢页表示入库，通知接口返回 2xx 只表示接收请求。 |
| 转化 | 查看浏览器事件、GTM 预览和 GA4 调试记录。确认成功提交后只记一次，刷新或直接打开感谢页不应新增事件。隐私设置可影响统计。 |
| 下载 | 使用独立的测试资料申请，验证下载按钮可见、文件匹配，复制下载地址到没有票据的浏览器无法直接取得文件。 |
| 异常 | 仅在隔离环境模拟通知报错和超时。确认客户留言保留，日志能追踪失败。入库失败应显示可重试提示，不跳成功页。不同产品使用相同留言也应分别入库。 |

## 失败追踪与撤回

- 默认配置沿用原库，按 `lead_notification_failure` 日志中的时间和编号排查。旧库不永久保存该编号。按时间与业务字段核对原单，查清 n8n 是否已接收再决定是否补发。
- 如需长期记录每笔通知状态，先确认扩展列齐全，备份并在测试库验证 `scripts/lead_delivery.sql`。经单独授权后再执行生产变更并设置 `LEAD_DELIVERY_TRACKING=1`。已存在的列不可重复添加。
- 仅在已开启追踪时使用 `scripts/retry_lead.mjs`。默认只读状态。超时要先核实下游是否已收到。若工作流已接收而 CRM 失败，只恢复下游失败步骤。人工补发应单独授权，避免销售重复跟进。
- 回执若在入库后丢失，重复请求可能被判为已保存而漏记转化。核单以 D1 为准。来源字段记录最近一次有效活动，浏览器在允许存储时最长保留 90 天。
- 未入库、型号丢失或联系入口失效时，停止继续推广，恢复上一个已验证的 Pages 部署。若启用了追踪，可关闭该开关，保留新增列和期间收到的询盘。
