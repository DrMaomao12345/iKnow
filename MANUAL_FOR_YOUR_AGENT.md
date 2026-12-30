# AI 助手手册

本手册面向可以使用 Mac 终端、并受设备所有者委托查询 macOS 个人知识图谱的 AI 助手。先执行第 0 节。运行任何命令前，阅读第 1 节和第 8 节。Apple 会随系统版本更新数据库结构。本文基于 macOS 26 验证，请用 `.schema` 确认表和列。文中 ID、姓名和联系方式均为占位示例。

---

## 0. 先征得同意

**查询前必须完成此步骤。**

从数据库读取的内容会进入你的上下文，并可能传给运行模型的服务商。数据库包含设备所有者的人际关系、联系人、通信对象、日历和照片，也可能包含对他人关系的推断及其分数。读取任何一行之前，由设备所有者决定是否同意让服务商接触这些信息。

先告诉设备所有者三件事：

1. 你所使用的模型和服务商。如果不知道，请明确说明。
2. 读取的内容可能传给服务商，并由服务商按其条款记录或保留。
3. 回答问题需要读取哪些信息，例如姓名、电话、邮箱、关系分数、通信对象和时间、日程，或消息正文。

**然后逐字询问，并等待回答：**

> 你当前使用的大语言模型服务商是否值得信任，而且你确信它不会滥用你的本地知识图谱数据？（是／否）

- 即使原请求听起来已授权，也要单独询问。
- 获得肯定答复前不要读取数据，也不要运行 `sqlite3`、Python 查询、iKnow API 请求或第 2.1 节的检查。
- 只有明确的肯定答复有效。沉默、换一个问题或「应该可以」都需要再次确认，或结束查询。
- 如果用户回答「否」，停止查询。可以使用 iKnow 的本地网页（运行 `python3 server.py` 后打开终端链接），或配合本地模型使用本手册。
- 每次会话确认一次。切换模型或服务商后，重新确认。

---

## 1. 查询规则

1. **只读打开。** 使用 `file:…?mode=ro` 打开每个数据库，如 `sqlite3 "file:$HOME/Library/IntelligencePlatform/graph.db?mode=ro"`。禁止执行 `INSERT`、`UPDATE`、`DELETE`、`CREATE`、`VACUUM`、`PRAGMA wal_checkpoint` 和 `PRAGMA journal_mode`。查询时，系统进程仍可能写入这些文件。
2. **`ATTACH` 也使用含 `mode=ro` 的 URI。** 例如 `ATTACH 'file:/path/x.db?mode=ro' AS x`。即使主连接是只读的，附加普通路径也可能以读写方式打开该数据库。
3. **不要设置 `immutable=1`。** 该设置会跳过可能含有最新记录的预写日志。读取失败时请报告错误。
4. **不要将数据复制到磁盘。** 不要把记录值写入文件、提交、Issue 或网络请求。直接在对话中向设备所有者提供答案。
5. **只读取回答问题需要的数据。** 优先查询数量或筛选后的记录。提取整表姓名、联系方式或消息正文前先询问。
6. **尊重其他人的隐私。** 只回答设备所有者的问题。
7. **用查询结果验证。** 手册提供了查询示例时，请实际验证结果。

---

## 2. 访问

### 2.1 完全磁盘访问权限

macOS 通过 TCC 隐私权限保护这些数据库。在“系统设置”→“隐私与安全性”→“完全磁盘访问权限”下添加运行 shell 的应用程序（终端、iTerm、VS Code、Claude 桌面应用程序等），然后退出并重新打开它。如果没有它，打开会失败并显示`unable to open database file`：权限问题，而不是丢失文件。沙盒代理还需要对`~/Library/IntelligencePlatform`、`~/Library/Messages`、`~/Library/Group Containers/group.com.apple.calendar`、`~/Library/Application Support/AddressBook`和`~/Pictures`的读取访问权限。

```sh
sqlite3 "file:$HOME/Library/IntelligencePlatform/graph.db?mode=ro" \
  "select count(*) from stable_graph" && echo readable
```

当设备所有者查询完毕后，提醒他们可以再次关闭“完全磁盘访问权限”：它涵盖了从该应用程序运行的所有内容。

### 2.2 文件位置

| 数据来源 | 路径 |
|---|---|
| 图谱及其派生视图 | `~/Library/IntelligencePlatform/` |
| 本体论（SQLite） | `~/Library/IntelligencePlatform/ontology.db` |
| 本体（JSON） | `Resources/`在`IntelligencePlatformCore.framework`下，在`/System/Library/PrivateFrameworks/`下 |
| 信息 | `~/Library/Messages/chat.db` |
| 日历 | `~/Library/Group Containers/group.com.apple.calendar/Calendar.sqlitedb` |
| 联系人（每个帐户一个） | `~/Library/Application Support/AddressBook/Sources/<source>/AddressBook-v22.abcddb` |
| 照片 | `~/Pictures/<library>.photoslibrary/database/Photos.sqlite` |

### 2.3 以只读模式打开数据库

从`~/Library/IntelligencePlatform`开始`sqlite3`：查询示例使用相对`file:`路径，并且 SQL 不会扩展`~`。将`:id`与`.param set :id <entity id>`绑定。

```sh
cd ~/Library/IntelligencePlatform
sqlite3 -header -column "file:graph.db?mode=ro"
```

在Python中，保留`text_factory`行；某些列不是有效的 UTF-8：

```python
import sqlite3, os
def ro(path):
    c = sqlite3.connect(f"file:{os.path.expanduser(path)}?mode=ro", uri=True)
    c.text_factory = lambda b: b.decode("utf-8", "replace")
    c.row_factory = sqlite3.Row
    return c
```

### 2.4 iKnow 查询接口

通过`sys.path`上的此存储库，`from api import db, vocab`（标准库，无服务器）提供`db.query("graph/graph.db", sql)`，`vocab.owner_id()`，`vocab.name_of(eid)`，`vocab.statements("stable_graph", subject=eid)`（方面折叠成语句），`vocab.plabel`/`vocab.clabel`（解码代码），`vocab.source_names(mask)`和`db.apple_time(v)`。嵌套存储以`__`命名，即`/`(`graph/Artifacts__siri__remembers__view.db`)；`sources/chat.db`、`sources/Calendar.sqlitedb`和`sources/Photos.sqlite`查找来源数据库。

如果所有者运行`python3 server.py`，则每个页面的 JSON 位于`http://127.0.0.1:8765/api/<page>`（`overview`、`identity`、`person?id=`、`kinship`、`comms`、`calendar`、`social`、`faces`、`certainty`、`retractions`、`device`、`exposure`）。从服务器打印的链接发送令牌（`-H "Authorization: Bearer $TOKEN"`）；向所有者询问它，因为它每次启动都会改变。`401`表示重新启动。当所有者共享您的输出时，添加`redact=1`以用编号替身替换姓名、电话号码和地址。

---

## 3. 数据库及主要表

下`~/Library/IntelligencePlatform`。忽略`-fullRebuild.db`暂存副本。

| 文件 | 表格 | 什么 |
|---|---|---|
| `graph.db` | `stable_graph`, `event_graph`, `expired_*`, `graph_state` | **图表**：人员、组织、地点、应用程序、群体；日历事件；撤回的行 |
| `ontology.db` | `class`, `predicate` | 解码每个代码 |
| `Artifacts/entityTagging/entityTagging.db` | `entity_tagging` | **关系评分表**（§6.6） |
| `Artifacts/siri/remembers/view.db` | `interactions`, `entities`, `interactionEntities` | **交互日志**：消息和通话作为元数据，无文本（§6.8） |
| `Artifacts/internal/views.db` | `handle_id`, `phperson_id_map`, `entity_alias`, `people_relationship`, … | 身份映射、别名、行为事件流 |
| `entityRelevanceInferences.db`于`Artifacts/entityRelevance/` | `person_entity_relevance`, … | 相关性排名（§6.10） |
| `entityImportanceSignals.db`，同目录 | `entityImportanceSignalsIDMap` | 最喜欢的、紧急联系人和 iCloud 家庭标志（§6.7） |
| `Artifacts/feature/features.db` | `kv` | 记分卡和排名的输入（§6.13） |
| `views.db` | `viewConfigRecord`, `viewState` | 存在哪些视图、它们读什么、何时运行 |
| `globalKnowledge.db` | `static_graph`, `live_graph` | **非个人**：Apple 参考知识，以及设备外查找的缓存 |
| `behaviors.db` | `histogram`, … | 行为直方图（应用程序、位置、Wi-Fi、焦点）；与图的关系不成立 |

其他`Artifacts/`存储主要是图表行的每个消费者副本。

---

## 4. 三元组数据库

### 4.1 表结构

`stable_graph`、`event_graph`和它们的`expired_`双胞胎共享这些列：

```sql
subject                INTEGER  -- entity id, 64-bit
predicate              TEXT     -- ontology code: 'PS33', 'nm_bundleID', …
relationshipId         INTEGER  -- 0 for a plain attribute; otherwise the id of a reified statement
relationshipPredicate  TEXT     -- '' for a plain attribute; otherwise the facet this row carries
object                 TEXT     -- the value (always TEXT, whatever it encodes)
sources                INTEGER  -- bitmask of the ingests that asserted it (§4.5)
confidence             DOUBLE   -- 0..1
sourceDuplicates       TEXT     -- the source records it came from, 0x1E-separated (§4.5)
timestamp              DOUBLE   -- Apple absolute time: when the row was written
```

### 4.2 图谱分层

`stable_graph`：人、组织、地点、团体、应用程序、所有者。`event_graph`：日历事件和预订。`expired_*`：撤回的行，保留其置信度、来源和时间戳，直到`graph_state.expiredTriplesPruneTimestamp`（第 6.12 节）。

### 4.3 陈述及其附属字段

具有`relationshipId = 0`和`relationshipPredicate = ''`的行是普通属性。否则它是**声明的一个方面**：方面共享`subject`、`predicate`和`relationshipId`，并且每个方面都携带一个`relationshipPredicate`及其值。电话号码是一个`PS520`语句，其中包含面`PS1`=`CS97`（其类型），`PS407`= 号码，`PS740`= 标签。由于分面重复（每个组成员一个`PS566`），因此按`relationshipId`分组并以`relationshipPredicate`为轴旋转到列表中。计算行数计算的是方面，而不是事实。

### 4.4 标识符和对象值

- 实体 ID 是有符号的 64 位且超过 2^53。只要 JavaScript 或浮点数接触到它们，就将它们保留为字符串。
- 参考文本为`md:<id>`；跟随`CAST(substr(object, 4) AS INTEGER)`。裸整数永远不是引用。
- 命名空间由头允许列表识别，而不是通过在`:`上拆分来识别。

| 头 | 点于 | 可以解决吗？ |
|---|---|---|
| `md:` | 该图中的另一个实体 | 是的 |
| `cnContact:` | 一条联系人记录：`<UUID>:ABPerson` | 是的，逐字记录（§7.1） |
| `phPerson:` | 照片人物集群：`<ZPERSONUUID>/L0/<nnn>` | 是（第 7.2 节） |
| `ekEvent:` | EventKit 事件：`<store persistent_id>:<item unique_identifier>`的 base64 SHA-256 | 是的，通过散列（§7.3） |
| `lsBundleRecord:` | 已安装的应用程序：捆绑包 ID 的 base64 SHA-256 | 是的，通过散列 |
| `sgEvent:`, `sgContact:` | Siri 建议在邮件和消息中找到的事件和联系人 | 不 |
| `inPerson:` | 一个有意图的人 | 不 |
| `faFamilyCircle:` | 家庭共享圈 | 不，但相同的标记意味着同一个圆 |
| `tel:`, `mailto:`, `http:`, `https:` | URI | n/a |

`PS407`和`PS406`方面还将电话号码和邮件地址作为文字保存。散列命名空间是未加盐的，因此是假名的，而不是匿名的。对象中的日期为 JSON (`NSDateComponents`:`year`,`month`,`day`,`hour`,`minute`,`timeZone.identifier`, ...);用`json_extract`阅读它们。全天条目没有`hour`。`nm_imputed*`刻面是 Apple 时间文本。

### 4.5 数据来源

- **`confidence`** 主要跟踪哪个摄取写入了该行（联系人 1.0，照片 0.9，数据库中检查的大多数其他 0.7-0.8），不确定。 0.8 可能意味着“由 0.8 的来源编写”。
- **`sources`** 是位掩码：测试`sources & (1<<n)`，而不是`GROUP BY sources`。该映射是根据经验得出的：

  |比特|摄取| |---|---| | 0 |联系方式 | | 1 |意图（INPerson）| | 5 |人脸簇照片 | | 8 |日历（EventKit）| | 10 | 10建议联系 | | 11 | 11活动建议 | | 13 |家庭共享| | 15 | 15应用目录 |

- **`sourceDuplicates`** 列出一行后面的源记录，用`char(30)`分隔：对“这是从哪里来”的最直接答案。
- `nm_associationReason`（在面部绑定上）将所有者断言和模型派生的原因保存在一个枚举中。对于别名，`nm_signalLabel``*_provided_alias`来自记录并生成`derived_alias`。

### 4.6 时间

大多数时间戳是自 2001 年以来的 Apple 秒：`datetime(x + 978307200, 'unixepoch', 'localtime')`。`chat.db``message.date`单位为纳秒（先除以1e9）；事件日期为 JSON（第 4.4 节）。`timestamp`是图表写入该行的时间，而不是事情发生的时间。

---

## 5. 图谱术语与代码

`SB`、`CS`和`PS`代码是本体的类、语句类型和谓词；`nm_`代码是 Apple 的本地扩展。使用`ontology.db`解码它们：

```sql
ATTACH 'file:ontology.db?mode=ro' AS o;
SELECT g.predicate, p.label, count(*) n
FROM stable_graph g LEFT JOIN o.predicate p ON p.id = g.predicate
GROUP BY 1 ORDER BY n DESC;
```

类：`SB104`人·`SB10`组织·`SB152`地点·`SB2`人类组·`SB144`软件·`SB472`日历事件。

| 代码 | 含义和方面 |
|---|---|
| `PS1` | 是（类代码） |
| `PS33` · `PS312` · `PS546` · `PS441` | 姓名 · 名字 · 中间名 · 姓氏 |
| `nm_isCurrentUser` | 所有者（确切地说是一个实体） |
| `PS102` | 与：其他地方的命名空间引用相同 |
| `PS520` | 联系信息：`PS407`电话、`PS406`电子邮件、`PS740`标签 |
| `nm_entityAliasRelationship` | 别名：`PS89`文本、`nm_signalLabel`、`nm_confirmationConfidence` |
| `nm_hasVisualIdentifier` | 脸部：`nm_visualIdentifier`（照片簇）、`nm_associationReason` |
| `PS500` | 雇主：`PS45`→`md:`组织，`PS548`部门 |
| `PS753` | 组：`PS566`→`md:`成员（重复） |
| `PS317` | 地址：`PS316`街道，`PS453`市，`PS315`邮政编码，`PS450`国家 |
| `PS225` | 地点：`PS107`→`md:`地点 |
| `nm_bundleID` · `PS194` | 应用程序包 ID · 发布者 |
| `PS33`·`PS51`（事件） | 标题 · **完整的描述，逐字**，通常由其他人撰写 |
| `nm_hasDate`（事件） | `PS29`开始，`PS30`结束 |
| `PS232`·`PS578`（事件） | 参加者·组织者：`PS143`→`md:`人 |
| `nm_virtualConferenceURL`（事件） | 加入链接和拨入（这里的`tel:`不是一个人） |

活动来自 EventKit（`sources`位 8：与会者，无描述）和建议（位 11：来自邮件的描述和预订，无与会者）。他们没有共同的主题；不要加入他们。

---

## 6. 查询示例

除非另有说明，否则反对`graph.db`。

### 6.1 识别设备所有者

```sql
SELECT subject FROM stable_graph WHERE predicate = 'nm_isCurrentUser';
```

从每个“顶尖人物”排名中排除此 ID。

### 6.2 查询人物

```sql
SELECT DISTINCT subject, predicate, relationshipPredicate, object
FROM stable_graph
WHERE (predicate IN ('PS33','PS312','PS441','PS546')
       OR (predicate = 'nm_entityAliasRelationship' AND relationshipPredicate = 'PS89'))
  AND object LIKE '%' || :name || '%';
```

通过通信标识符：`PS520`的`PS407`/`PS406`方面（比较电话号码的最后 9 位数字），或`internal/views.db`中的`SELECT id FROM handle_id WHERE handle = :handle`。许多实体没有名字；通过它们的手柄来标记它们，并且永远不要发明它们。

### 6.3 查看实体记录

```sql
ATTACH 'file:ontology.db?mode=ro' AS o;

-- outbound: every row with this subject, decoded
SELECT g.predicate, p.label, g.relationshipId AS rid,
       g.relationshipPredicate AS facet, f.label AS facet_label,
       g.object, g.confidence, g.sources,
       datetime(g.timestamp + 978307200, 'unixepoch') AS written
FROM stable_graph g
LEFT JOIN o.predicate p ON p.id = g.predicate
LEFT JOIN o.predicate f ON f.id = g.relationshipPredicate
WHERE g.subject = :id
ORDER BY g.predicate, g.relationshipId, g.relationshipPredicate;

-- inbound: who points at it (groups, employees, events it attends)
SELECT 'stable' AS layer, subject, predicate, relationshipPredicate FROM stable_graph WHERE object = 'md:' || :id
UNION ALL
SELECT 'event', subject, predicate, relationshipPredicate FROM event_graph WHERE object = 'md:' || :id;
```

相同的 id 键`entity_tagging`、`entityImportanceSignalsIDMap`、`person_entity_relevance`、`handle_id`和`phperson_id_map`。

### 6.4 联系方式和雇主

```sql
SELECT relationshipId,
  max(CASE WHEN relationshipPredicate = 'PS407' THEN object END) AS phone,
  max(CASE WHEN relationshipPredicate = 'PS406' THEN object END) AS email,
  max(CASE WHEN relationshipPredicate = 'PS740' THEN object END) AS label,
  max(sources) AS sources
FROM stable_graph WHERE predicate = 'PS520' AND subject = :id
GROUP BY relationshipId;

SELECT e.subject AS person, org.object AS organisation, dep.object AS department, e.confidence
FROM stable_graph e
JOIN stable_graph org ON org.subject = CAST(substr(e.object, 4) AS INTEGER) AND org.predicate = 'PS33'
LEFT JOIN stable_graph dep ON dep.subject = e.subject AND dep.relationshipId = e.relationshipId
                          AND dep.relationshipPredicate = 'PS548'
WHERE e.predicate = 'PS500' AND e.relationshipPredicate = 'PS45' AND e.subject = :id;
```

从`PS740`标签上剥离`_$!<…>!$_`标记以进行显示。面簇是`nm_hasVisualIdentifier`的`nm_visualIdentifier`面（第 7.2 节）。

### 6.5 地址

```sql
SELECT subject, relationshipId,
  max(CASE WHEN relationshipPredicate = 'PS316' THEN object END) AS street,
  max(CASE WHEN relationshipPredicate = 'PS453' THEN object END) AS city,
  max(CASE WHEN relationshipPredicate = 'PS315' THEN object END) AS postcode,
  max(CASE WHEN relationshipPredicate = 'PS450' THEN object END) AS country
FROM stable_graph WHERE predicate = 'PS317'
GROUP BY subject, relationshipId;
```

一个人的地址通常是从他们的名片上复制的。在说“X 住在”之前检查主题的班级 (`PS1`)。

### 6.6 关系评分表

`Artifacts/entityTagging/entityTagging.db`。`mdid`是 TEXT 形式的实体 ID。

```sql
-- open entityTagging.db, then:
ATTACH 'file:graph.db?mode=ro' AS g;

SELECT t.mdid,
       (SELECT object FROM g.stable_graph n WHERE n.subject = CAST(t.mdid AS INTEGER)
          AND n.predicate = 'PS33' ORDER BY n.confidence DESC LIMIT 1) AS name,
       (SELECT object FROM g.stable_graph k WHERE k.subject = CAST(t.mdid AS INTEGER)
          AND k.predicate = 'PS1' AND k.relationshipId = 0 LIMIT 1) AS class,
       round(t.familyAndFriends, 3) ff, round(t.family, 3) fam, round(t.friend, 3) friend,
       t.partner, t.mother, t.father, t.sibling, t.child, t.myself
FROM entity_tagging t
ORDER BY t.familyAndFriends DESC LIMIT 40;
```

- 分数是推断出来的。大多数列都是稀疏的，有一些量化值（0.125、0.25、0.5）；`family`和`familyAndFriends`不是。它们的计算方式没有记录。
- 得分较高，组织可以像家人一样得分。将分数与表的其余部分（而不是 0.5）进行比较，并检查证据（第 6.13 节）。
- 该表没有时间戳，可以对实时图表已删除的实体进行持续评分。检查`mdid`中是否仍有行`stable_graph`。
- 没有任何记录可以读取这些分数。不要说记分卡“决定”任何事情。

### 6.7 家庭关系线索

```sql
-- in Artifacts/entityRelevance: entityImportanceSignals.db
SELECT entityIdentifier, isFavorite, isEmergencyContact, isICloudFamily, relationshipLabel
FROM entityImportanceSignalsIDMap
WHERE isFavorite OR isEmergencyContact OR isICloudFamily OR coalesce(relationshipLabel, '') <> '';
```

共享所有者`faFamilyCircle:`代币的实体位于其家庭共享圈中；具有`sources`位 13 的`PS753`组是家庭共享组。这些以及所有者在“联系人”(§7.1) 中键入的关系均已声明；推断记分卡。他们可以不同意：并排报告并说出哪个是哪个。

### 6.8 通信记录

`Artifacts/siri/remembers/view.db`。`interactions`每条消息或调用有一行（`domain`、`bundleId`、`direction`、`handlingStatus`、`startDate`、`durationSeconds`、`contentHash`、`isLocal`、`remoteDeviceId`）。`entities`持有对应项（`type``Person`、`PersonHandle`或`MessageGroup`；`id`是通信标识符；`fields`JSON 具有`name`）。`interactionEntities (interactionRowid, entityRowid, parameter)`将它们链接起来，具有`sender`和`recipients`等角色。

首先确定`direction`在这台 Mac 上的含义；不要假设苹果的公共枚举。只有传入的交互才有`sender`：

```sql
SELECT i.direction, count(*) n,
  sum(EXISTS(SELECT 1 FROM interactionEntities ie WHERE ie.interactionRowid = i.rowid AND ie.parameter = 'sender')) AS with_sender
FROM interactions i GROUP BY 1;
```

同理，`Calls`行中`durationSeconds > 0`的`handlingStatus`为通话接通状态。顶级同行：

```sql
ATTACH 'file:Artifacts/internal/views.db?mode=ro' AS iv;

SELECT h.id AS entity, count(DISTINCT i.rowid) AS interactions,
       sum(i.domain = 'Calls') AS calls, sum(i.domain = 'Messages') AS messages,
       datetime(min(i.startDate) + 978307200, 'unixepoch', 'localtime') AS first,
       datetime(max(i.startDate) + 978307200, 'unixepoch', 'localtime') AS last
FROM entities e
JOIN iv.handle_id h ON h.handle = e.id
JOIN interactionEntities ie ON ie.entityRowid = e.rowid
JOIN interactions i ON i.rowid = ie.interactionRowid
WHERE e.type = 'PersonHandle'
GROUP BY h.id ORDER BY interactions DESC LIMIT 25;
```

当您回答时，请说日志覆盖了有限的窗口（对其进行测量）并且仅保存元数据，不保存消息文本。`contentHash`是一个线程键：它计算对话，而不是消息。`handle_id`是多对多。带有`isLocal = 0`的行来自所有者的另一台设备；在说“在这台 Mac 上”之前先数一下它们。

### 6.9 日历

```sql
SELECT st.subject AS event,
       (SELECT object FROM event_graph t WHERE t.subject = st.subject AND t.predicate = 'PS33' LIMIT 1) AS title,
       printf('%04d-%02d-%02d %02d:%02d',
              json_extract(st.object, '$.year'), json_extract(st.object, '$.month'),
              json_extract(st.object, '$.day'), coalesce(json_extract(st.object, '$.hour'), 0),
              coalesce(json_extract(st.object, '$.minute'), 0)) AS starts,
       json_extract(st.object, '$.timeZone.identifier') AS tz
FROM event_graph st
WHERE st.relationshipPredicate = 'PS29'
ORDER BY starts;

-- the people the owner shares the most events with
SELECT CAST(substr(object, 4) AS INTEGER) AS person, count(DISTINCT subject) AS events
FROM event_graph
WHERE predicate = 'PS232' AND relationshipPredicate = 'PS143'
  AND object <> 'md:' || (SELECT subject FROM stable_graph WHERE predicate = 'nm_isCurrentUser')
GROUP BY 1 ORDER BY events DESC LIMIT 25;
```

每个日期都是其自己的`tz`中的挂钟时间。大多数与会者只是他们被邀请的地址。仅根据问题需要引用描述。图表包含日历的一部分；`Calendar.sqlitedb`拥有所有这些（§7.3）。

### 6.10 相关性

```sql
-- in Artifacts/entityRelevance: entityRelevanceInferences.db
SELECT mdid, round(relevanceScore, 4) AS score,
       json_extract(explanation, '$.positiveContributions') AS pushed_up,
       json_extract(explanation, '$.negativeContributions') AS pushed_down
FROM person_entity_relevance ORDER BY relevanceScore DESC LIMIT 20;
```

`person_entity_longterm`为长视版本；`loi_entity_relevance`排名。它的输入包括时间、地点和 Wi-Fi 环境。 JSON的解释是Apple自己的归属：引用它，不要发明理由。

### 6.11 已安装的应用程序

```sql
SELECT subject, object AS bundle_id,
       datetime(timestamp + 978307200, 'unixepoch') AS first_asserted
FROM stable_graph WHERE predicate = 'nm_bundleID';
```

`first_asserted`是图表写入该行的时间，而不是安装日期。

### 6.12 图谱撤回的记录

```sql
SELECT fate, count(*) FROM (
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM stable_graph l WHERE l.subject = e.subject AND l.predicate = e.predicate
                 AND l.relationshipPredicate = e.relationshipPredicate AND l.object = e.object) THEN 'reasserted'
    WHEN EXISTS (SELECT 1 FROM stable_graph l WHERE l.subject = e.subject AND l.predicate = e.predicate) THEN 'superseded'
    WHEN EXISTS (SELECT 1 FROM stable_graph l WHERE l.subject = e.subject) THEN 'withdrawn'
    ELSE 'entity gone' END AS fate
  FROM expired_stable_graph e) GROUP BY fate;
```

对事件层重复此操作。许多过期的行是重写，而不是删除。存档仅追溯到`graph_state`中的`expiredTriplesPruneTimestamp`（测量时间为 48 小时），因此它显示最近的更改，而不是历史记录。

### 6.13 分数背后的证据

`Artifacts/feature/features.db`，表`kv (viewName, featureName, subidentifierName, value)`；每人行有`subidentifierName = 'md:<id>'`。查看`personEntityTaggingFacts`保存标记器评估的事实（`sameLastName`、`iCloudFamilyMember`、`photosPersonAge`，...）；`personEntityTagging`和`photosPersonEntityTagging`具有行为特征。`value`是一个`NSKeyedArchiver`plist：

```python
import plistlib
def feature(blob):
    objs = plistlib.loads(blob)["$objects"]
    top = objs[1]
    deref = lambda u: objs[u.data] if isinstance(u, plistlib.UID) else u
    return deref(top.get("type")), deref(top.get("value"))
```

一行意味着提出了问题，而不是答案是肯定的。计算真实值。

---

## 7. 来源数据库

也打开这些`mode=ro`。

### 7.1 通讯录

从`cnContact:<UUID>:ABPerson`中去掉头部，其余部分逐字匹配`ZABCDRECORD.ZUNIQUEID`，包括后缀；一些匹配`ZLINKID`。搜索每个帐户的`AddressBook-v22.abcddb`。

```sql
SELECT Z_PK, ZFIRSTNAME, ZLASTNAME, ZORGANIZATION FROM ZABCDRECORD WHERE ZUNIQUEID = :cn OR ZLINKID = :cn;
SELECT ZNAME, ZLABEL FROM ZABCDRELATEDNAME WHERE ZOWNER = :pk;  -- relations the owner typed
```

`ZABCDRELATEDNAME`是所有者声明的内容（“母亲”、“伴侣”）；将其放在记分卡旁边。电话、邮件和邮寄地址位于`ZABCDPHONENUMBER`、`ZABCDEMAILADDRESS`和`ZABCDPOSTALADDRESS`中，作者为`ZOWNER`。

### 7.2 照片

`nm_visualIdentifier`(`<ZPERSONUUID>/L0/<nnn>`) 在第一个`/`之前的部分是明文的`ZPERSON.ZPERSONUUID`。

```sql
SELECT Z_PK, ZFULLNAME, ZDISPLAYNAME FROM ZPERSON WHERE ZPERSONUUID = :uuid;

SELECT a.ZUUID, datetime(a.ZDATECREATED + 978307200, 'unixepoch', 'localtime') AS taken
FROM ZDETECTEDFACE f JOIN ZASSET a ON a.Z_PK = f.ZASSETFORFACE
WHERE f.ZPERSONFORFACE = :person_pk AND a.ZTRASHEDSTATE = 0
ORDER BY a.ZDATECREATED DESC;
```

通过计算`ZDETECTEDFACE`行来调整簇大小；`ZFACECOUNT`是陈旧的缓存。场景标签通过`ZMEDIAANALYSISASSETATTRIBUTES`连接，而不是`ZASSET`。软生物识别面部代码没有标签表：仅报告覆盖范围。纬度或经度`-180.0`表示没有位置。

### 7.3 日历

SQLite 没有 SHA-256，因此在 Python 中构建`ekEvent:`查找（保留填充）：

```python
import base64, hashlib
rows = cal.execute("""
  SELECT ci.ROWID, s.persistent_id || ':' || ci.unique_identifier
  FROM CalendarItem ci JOIN Calendar c ON c.ROWID = ci.calendar_id JOIN Store s ON s.ROWID = c.store_id
  WHERE ci.unique_identifier IS NOT NULL AND s.persistent_id IS NOT NULL""")
by_token = {"ekEvent:" + base64.b64encode(hashlib.sha256(p.encode()).digest()).decode(): rid
            for rid, p in rows}
```

`CalendarItem`有`summary`、`description`、`start_date`、`end_date`和`location_id`；`Participant`有`email`、`role`和`status`。`sgEvent:`代币没有已知的本地原像。

### 7.4 信息

没有图表行指向消息。通过 **handle** 连接，到达整个线程。

```sql
-- chat.db
SELECT h.ROWID, h.id, h.service FROM handle h WHERE lower(h.id) = lower(:handle);

SELECT datetime(m.date / 1e9 + 978307200, 'unixepoch', 'localtime') AS at,
       m.is_from_me, m.text, length(m.attributedBody) AS rich_bytes
FROM message m WHERE m.handle_id = :handle_rowid
ORDER BY m.date DESC LIMIT 50;
```

在当前的 macOS 上，正文通常仅采用`attributedBody`格式，作为`NSString`标记后运行的 UTF-8。`chat.db`只保存消息；其他信使仅作为元数据出现在交互日志中。这是这里最敏感的加入：仅在所有者要求时才读取消息文本。

---

## 8. 常见查询误区

每个人都给出了错误的答案，没有错误。

1. 普通`ATTACH`是可读写的，而`immutable=1`隐藏了最新的事实（§1）。
2. 在`:`上拆分以查找命名空间（第 4.4 节）。
3. 计算行而不是语句（第 4.3 节）。
4. `GROUP BY sources`（位掩码），并用逗号分隔`sourceDuplicates`（第 4.5 节）。
5. 将日期对象转换为数字：它是 JSON，每个事件都发生在 2001-01-01。
6. 将`timestamp`读取为事件时间（第 4.6 节），或将`0.0`读取为日期（表示“从不”；过滤`> 0`）。
7. 通过 JavaScript 或浮点数的实体 ID（第 4.4 节）。
8. 在没有`CAST(mdid AS INTEGER)`的情况下加入`mdid`(TEXT) 。
9. 从联系人 ID 中剥离`:ABPerson`（第 7.1 节）或从令牌中剥离`=`填充。
10. 将`direction`或`handlingStatus`信任给 Apple 的公共枚举，或将`contentHash`作为消息 ID（第 6.8 节）。
11. 事件层`tel:`作为人员号码；加入 EventKit 和建议活动 (§5)。
12. `ZFACECOUNT`，以及加入到`ZASSET`的场景标签（§7.2）。
13. 联系人排名中的所有者。
14. 读取`-fullRebuild`暂存副本。
15. 选择任意`PS33`：有些实体有两个；按置信度排序，然后按长度排序。
16. 固定列列表：从`pragma table_info(entity_tagging)`读取分数列。发布改变了它们。
17. 相隔一秒读取的两个实时存储不是一个快照。

---

## 9. 图谱的相关组件

说出已建立的内容以及停止的地方。

- **Builder**：`knowledgeconstructiond`和`intelligenceplatformd`（两者都有手册页），大约每天一次，在每个源阶段使用主电源。
- **目的**：主要是实体解析和相关性，决定话语意味着哪个人、地点或应用程序。 Apple 在 *Growing and Serving Large Open-domain Knowledge Graphs*（SIGMOD 2023，arXiv 2305.09464）中描述了该设计。
- **读者**：具有私有`com.apple.private.intelligenceplatform.*`权利的程序，每个程序都列出了它可以读取的视图（`codesign -d --entitlements - <path>`）。 Siri 推理（`siriinferenced`）拥有最广泛的列表； Apple Intelligence运行时（`generativeexperiencesd`）可以读取图形层。未发现第三方程序，但未检查`/Applications`中的应用程序。`views.db`中的`viewConfigRecord`列出了视图。
- **离开 Mac**：没有发现图表内容同步或上传的证据，这是一个公开的负面影响，而不是干净的负面影响。`globalKnowledge.db`的`live_graph`缓存在设备外应答的查找。备份是否包含图表尚未确定。
- **加密**：除了 TCC 和卷加密 (FileVault) 之外，没有发现任何加密。
- **删除**：删除联系人、事件或照片会删除以后运行时派生的事实；记分卡可能会滞后（§6.6）。没有面向用户的控件。

---

## 10. 数据范围和已知限制

- 消息和邮件正文不在图中；消息文本仅在`chat.db`中。在邮件中找到的事件确实会输入，作为`sgEvent`实体。除了短暂的提款窗口之外，没有任何历史记录。
- 未解码：`behaviors.db`和`internal/views.db`中的直方图 BLOB、`communicationMechanism`代码、`*ContextEvents`标识符表示的内容、超出 §4.5 的`sources`位以及标记器的内部阈值。这么说；别猜。

---

## 11. 如何呈现查询结果

- 说出答案来自哪一层：联系人卡（复制，位 0）、记分卡（推断）或交互日志。
- 给出比例：分母、分数表的其余部分以及列表是否有上限。
- 说“数据库说”，而不是“苹果认为”。
- 报告缺勤结果：“没有人脸簇与 X 绑定”。
- 根据未解决的实体所拥有的内容来命名它们：通信标识符、地址、“您的 4 个事件中的未透露姓名的人”。
- 保持语气简单：用数字代替形容词。
- 如果 iKnow 正在运行，请指向匹配的页面。`api/`模块是参考实现；他们的文档字符串列出了他们关闭的陷阱。
