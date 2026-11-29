# 域名、HTTPS 与多站点

生产服务器：阿里云 ECS 北京，Debian 12，Nginx 1.22，单机多站点。

## 域名与 DNS

- 域名：`xxtsoft.top`，注册于 **NameSilo**
- DNS 托管：**Netlify DNS**（NS 为 `dns*.p0*.nsone.net`）
- 站点域名：`opensurvey.xxtsoft.top` → A 记录 `123.56.69.24`

Netlify 面板添加记录路径：`app.netlify.com/domains` → `xxtsoft.top` → **DNS records** → **Add new record**：

| Type | Name | Value |
|---|---|---|
| A | `opensurvey` | `123.56.69.24` |

以后再开子域名，同样加一条 A 记录即可。

### 关于备案

`xxtsoft.top` 在 NameSilo 注册，**无法做国内 ICP 备案**（备案要求域名在境内持牌注册商）。
目前的实际状况（2026-11 实测）：域名解析到阿里云北京 ECS，80/443 访问正常，未被拦截。
如果后续被阿里云要求备案并阻断，只有三条路：

1. 把域名转入阿里云/腾讯云并备案（3~20 个工作日）
2. 换香港/海外服务器
3. 前面挂 Cloudflare 代理（不一定能绕过，取决于拦截方式）

## Nginx 结构

```
/etc/nginx/
├── snippets/opensurvey-app.conf   # OpenSurvey 公共配置（静态 dist + /api 反代）
├── sites-available/
│   ├── 00-default.conf            # 兜底：用 IP 或未配置域名访问时走 OpenSurvey
│   └── opensurvey.conf            # opensurvey.xxtsoft.top，含 443 证书
└── sites-enabled/                 # 只放软链接
```

- `00-default.conf` 是 `default_server`，所以 `http://123.56.69.24` 依然能打开（HTTP）。
- `opensurvey.conf` 由 certbot 托管 443，80 会自动 301 跳到 https。
- 改 OpenSurvey 的 location / gzip / 反代，只改 `snippets/opensurvey-app.conf` 一处。

## 新增一个项目（子域名方式）

假设新项目是个 Node 服务，跑在 `127.0.0.1:3100`：

**1. 起服务**（示例 systemd unit，按项目改路径和端口）

```ini
# /etc/systemd/system/myapp.service
[Unit]
Description=MyApp
After=network.target

[Service]
Type=simple
User=myapp
WorkingDirectory=/opt/myapp
ExecStart=/usr/local/bin/node dist/main.js
Restart=always
RestartSec=3
Environment=NODE_ENV=production
Environment=PORT=3100
# 小内存机器上限制一下，避免拖垮整机
MemoryHigh=600M

[Install]
WantedBy=multi-user.target
```

```bash
systemctl daemon-reload && systemctl enable --now myapp
```

**2. 加 Nginx 站点**

```bash
new-site app.xxtsoft.top 3100            # 只开 HTTP
new-site app.xxtsoft.top 3100 --https    # 同时签证书 + 强制 HTTPS（DNS 要先解析好）
```

`new-site` 还支持静态站：

```bash
new-site docs.xxtsoft.top static:/var/www/docs --https
```

**3. DNS**

在 Netlify 加一条 A 记录：`app` → `123.56.69.24`。

## 证书

- 签发：`certbot --nginx -d <域名> --redirect`（Let's Encrypt，ECDSA，90 天）
- 自动续期：`certbot.timer`（systemd timer，每天跑两次，到期前 30 天续）
- 查看：`certbot certificates`
- 手动续：`certbot renew --dry-run` 验证，`certbot renew` 实际续期
- 证书位置：`/etc/letsencrypt/live/opensurvey.xxtsoft.top/`

## 端口与安全组

| 端口 | 用途 | 安全组 |
|---|---|---|
| 22 | SSH | 放行 |
| 80 | HTTP（跳 HTTPS / ACME 验证） | 放行 |
| 443 | HTTPS | 放行 |
| 3000 | OpenSurvey 后端 | 仅本机，不对外 |

新项目一律监听 `127.0.0.1`，由 Nginx 反代，不要把端口直接暴露到公网。
