# 走进阿咩豹的小木屋

[v2.6.1 动作预览（24 秒，无声）](./lodge-motion.mp4) · 18 组动作共 392 帧。结尾演示打招呼、取柴和添火。v2.6.1 修复了搬柴时多出小手的问题，木柴从身侧递到原画的前鳍下方。

[v2.5.2 的「去购物」和爱心入口](./lodge-shopping.png) · [添柴、翻书、轻摇菜篮和掀锅选菜（旧版 16 秒无声预览）](./lodge-interactions.mp4) · [成品菜插画与翻页细节](./lodge-cookbook.png)

[小屋日常与页面互动（40 秒无声视频）](./lodge-life.mp4) · [冰箱开门](./lodge-fridge.png) · [抱着菠菜](./lodge-reminder.png) · [地毯上打盹](./lodge-nap.png) · [储物柜](./lodge-pantry.png) · [翻开菜谱](./lodge-recipe.png)

网页版和[安卓本地版](../android/README.md)都默认在解锁后进入小屋。网页版启动本地服务 `npm run dev` 后，访问[首页](http://127.0.0.1:8788/)即可。之前保存的 `?room=1` 链接仍然有效，想直接打开原来的菜单可以用 `?room=0`。

## 在屋里做什么

| 点这里 | 会发生什么 |
| --- | --- |
| 桌上的书 | 翻过一页，进入菜谱，可以搜索、筛选和看步骤 |
| 绿色冰箱 | 先开门，再打开全部库存，清除上次的搜索和区域筛选。再点一次可跳过开门动画 |
| [木质储物柜](./lodge-cupboard.mp4) | 玻璃门向两侧打开，托盘滑出，展示最多四种常温食材。同名分包只展示一次。空柜不显示托盘。随后进入完整的常温库存页 |
| 炉灶上的红锅 | 掀开锅盖，从当前筛选里抽一道菜。再点锅换菜，点图或菜名打开这道菜的详情。点空处或按 Esc 可以收起 |
| 菜篮子「去购物」 | 菜篮轻摇一下，直接打开「买菜好物」。访客也可以浏览 |
| 右上角的爱心 | 家人点这里查看想吃清单，角标显示已点的菜数。清单为空时不显示角标，访客看不到爱心 |
| 壁炉旁的柴篮或炉底的柴堆 | 阿咩豹取一块木柴，抱到炉边添火，火光变亮后慢慢回落 |
| 窗户、壁炉、阿咩豹 | 看雪、烤火，或和阿咩豹打招呼 |
| 左上角的太阳或月亮 | 依次预览午间、深夜，然后恢复本地时间 |
| 页面木沿上的阿咩豹 | 根据当前页面和筛选结果换一句提示 |

翻书、开冰箱、开储物柜、摇菜篮时，再点一次可跳过动作。页面左上角可以回小屋。右上角能隐藏路标或暂停动画。系统开启“减少动态效果”时默认暂停，仍可点锅挑菜。访客看不到冰箱和储物柜的入口。

## 阿咩豹的一天

- 默认跟随设备时间。早上 6 点换成晨光，傍晚 6 点点亮灯串。早餐、午餐、晚餐时段会先翻书，晚上 10 点到次日 6 点会在地毯上多睡一会。点标题切换的时段只影响小屋演示，库存天数保持实际时间。
- 行动时会交替挪步、用前鳍撑起身体向前拱和肚皮弹跳。点菜时小屋会认出新增的订单，报出菜名并跑去翻书。在其他页面点菜会先给一句回应，回小屋再播放动作。初次载入的旧清单不会触发通知。
- 冰箱门打开后展示部分冷冻、冷藏食材，使用库存里选择的图标。每层最多三样，同名分包只画一次。所有条目和分包仍在原有库存页面。
- 提醒沿用“放入日期”和“几天后提醒检查”。到了检查日、接近提醒日或还剩一天时，阿咩豹会抱着其中最早需要检查的食材。提醒不代表包装上的到期日。筛选常温区时，顶栏只会提起当前结果中的食材。
- 详情页沿用按主料匹配库存的结果。点提示可以轮流看待检查的食材、缺的主料、份量倍率和步骤数。访客不会看到家庭库存和点菜内容。

## 范围

- 小屋沿用当前平台的登录、权限、备份、菜谱和库存。安卓本地版直接读写手机里的数据，不会与其他设备同步。网页版使用自己的服务器数据，可以收到其他设备新点的菜。
- 安卓安装包内置完整的小屋背景、动画和图标，可以离线浏览。网页版在首次联网打开时缓存小屋资源。相册分享和菜谱直达链接仍优先打开对应页面。
- [入口与点击区域](../public/room/room.js)和[角色活动](../public/room/scene.js)分别使用画面百分比定位。手机和电脑各有一幅画稿。调整家具时同步修改相应的 `tall` 或 `wide` 坐标。
- 画面用二维背景、逐帧角色和 Canvas 的光晕、蒸汽、飘雪来表现景深。冰箱按画面中的铰链位置开门。[作息与提示规则](../public/room/life.js)和[页面上的豹豹](../public/room/companion.js)共用现有的数据，演示视频使用独立样例库。
- 初版留档有[电脑横屏](./lodge-desktop.png)、[手机竖屏](./lodge-reading.png)和[早期无按钮版本](./lodge-walk.mp4)。

## 插画与生成提示词

v2.6.0 沿用原画，用 H3 生成动作后挑帧、去底、对齐地面，按动作导出透明 WebP 横排图集。每格 160 × 160 像素，每组 14 到 24 帧。游戏界面只读取图集，播放时无需连接生成设备。

- [动作与帧数](../public/js/ameibao.js)供小屋、页面提示和庆祝浮层共用。[场景播放器](../public/room/scene.js)按照路程分配完整的步态周期，打哈欠后只循环呼吸，取柴与抛柴跟随前鳍位置。库存提醒的食材来自当前库存。
- [横屏木屋](../public/room/lodge.webp)和[竖屏木屋](../public/room/lodge-tall.webp)共用这些动作。每个动作的文件名为 `public/room/bao-动作名.webp`。调整帧数后同步更新动作表，新增文件时还需更新 [离线缓存清单](../public/sw.js)。

原有的[阿咩豹 32 帧图集](../public/room/ameibao.webp)保留作加载期间的静态画面。图集为 4 列 8 行，单格 192 × 192 像素。

新增[横屏晨光](../public/room/morning-wide.webp)、[竖屏晨光](../public/room/morning-tall.webp)、[冰箱内侧](../public/room/icebox.webp)和[日常动作 16 帧](../public/room/daily.webp)。日常图集四行依次是肚皮移动、打盹、探头和抱食材。每帧 192 × 192 像素。

### 横屏木屋

独立原画。

```text
Use case: illustration-story. Create a gorgeous original high-end HD-2D pixel-art RPG environment background for a cozy interactive cooking diary. Wide landscape 16:9, full bleed, one contiguous room, NO people or characters or creatures, no UI, no words or labels. The camera is inside the room, like a walkable slightly top-down 2.5D dollhouse stage in a cozy life sim, straight-on and symmetrical facing the back wall, camera elevated 25 degrees looking down. All floor and walls reach image edges. No exterior cutaway. Detailed crisp luxurious chunky pixel clusters and recognizable silhouettes with rich volumetric pixel lighting, parallax-like depth, shallow focus on foreground only. NOT a photo or soft painting. Magical warm Nordic winter log cabin kitchen at blue hour. Rich honey pine wood plank walls with chunky log beams, hanging dried citrus & herbs, tiny string lights, folk red and cream textiles, sage-green painted cabinetry, copper pans, little knitted motifs. Deep glowing amber and crimson firelight, cool indigo-blue snow outdoors, soft rimlight, cozy and lived-in. Lots of glorious depth.
Meticulous playable level design. Left to right ALONG THE BACK WALL: at left x=12% a large stone hearth with lively open golden orange wood fire, dark iron trim, firewood, little candles and red bunting on mantel. At x=29% one tall, highly readable CLOSED vintage seafoam mint-green two-door fridge, chrome handles, tiny cute magnets, nothing obstructing it. Center x=50% a wide magical arched timber-framed picture window with snowy pine trees, a few tiny glowing cabins, soft starry blue dusk sky outside, red checked curtains pulled back, cushioned window seat below. To right of window x=68% a dark iron cooking range with one bright vermilion-red enameled stew pot with steam, copper pots above. At x=88% right side a distinctive tall honey wood dry pantry hutch, open shelves with many glass jars of grain and preserves, little sacks, wooden drawers. Let each of those five objects be large, distinct, unobstructed, spaced physically apart. Below the wall leave a large, calm and EMPTY walkable honey plank floor across middle x=20%-80% y=60%-92%, with an understated oval braided terracotta and cream woven rug in center, pool of golden soft light. Absolutely MUST include in foreground at x=19%, y=79% one small rustic reading desk with a LARGE clearly visible thick wide open cookbook facing camera, cream pages with tiny colorful drawings of vegetables, red ribbon bookmark, and a tiny lit brass lamp. Opposite, at x=84%, y=81% a large handled wicker shopping basket of leeks, carrots, bread and apples, on a low stool. These foreground objects do NOT touch or cover any other object. Bottom corners cropped out-of-focus plants and braided textiles. No central table, no island, no blocking floor. Single polished production-ready cozy game environment.
```

### 竖屏木屋

参考上面的横屏原画重新构图。

```text
Use case: illustration-story. The supplied room artwork is a reference for this exact original kitchen's style, furniture and lighting. Redesign and repaint it as a new TALL SMARTPHONE PORTRAIT composition 9:16, full bleed wallpaper. Beautiful HD-2D pixel-art RPG walkable kitchen, rich golden firelight, blue snow, same tactile crisp pixel clusters, lots of depth, subtle shallow focus in near foreground. No people animals or characters, no UI, words or lettering. Elevated camera looking slightly down, straight at the rear wall INSIDE the same Nordic log cabin. Re-stage the furniture to fit all seven objects into ONE narrow room. NOT just a crop. Top 8 percent dark wooden beams. Strong inviting arched picture window with star pendant and red curtains looking out on snowy pine forest and little cottages in upper center. Golden string lights. In upper left x=16%, y=33% a CLOSED tall mint green retro two-door fridge with little magnets. In upper right x=84%, y=33% a tall rustic wooden pantry hutch packed with jars and preserves. Directly UNDER WINDOW centered between fridge and shelves at x=50%, y=39% a stone fireplace with clearly visible brilliant orange fire, lit candles, knitted bunting. Central honey wooden plank floor EMPTY walkable from y=48% to y=79% with an oval warm faded red braided rug in center. On the RIGHT edge of the room at x=86% y=59%, halfway down right wall, iron cooking stove with a single very readable bright red stew pot with steam on it and some copper pans. Foreground lower LEFT x=20%, y=80%, a low writing desk with a LARGE open red-bound cookbook with red ribbon, cream pages with little illustration of carrots, lit desk lamp; foreground lower RIGHT x=82% y=81% one large handled wicker grocery basket full of leeks, carrots and bread on a short wooden stool. Foreground at bottom corners a little out-of-focus plaid fabric and greenery. Crossable floor between book and basket. Keep visual separation between all 7 distinct navigation objects. No other tables or island, just the rug in center. A tall vertical 9:16 painting, absolutely no borders, no text, no labels.
```

### 阿咩豹的第一组动作

参考项目里的[阿咩豹图标](../public/icons/icon-192.png)。

```text
Use case: illustration-story. Create a transparent square PNG 4x4 pixel-art animation SPRITE ATLAS of the same original baby seal chef mascot seen in the supplied app icon, for an HD-2D cozy pixel art winter log cabin kitchen. The reference is for this user's own character design. Adapt just the seal, NO square background, NO magnifying glass or utensils unless specified. Full body, kawaii very round plump fluffy ivory-white baby seal, big dark gray two-lobed freckled muzzle and black nose, tiny dark oval eyes and short eyebrow dots, blush-peach cheeks, white chef hat with soft blue headband and cornflower blue apron with a tiny red heart on the front. Short flippers, little tail, no human limbs. Strong dark warm brown pixel contours, crisp stair-step pixel art, warm highlights and cool lavender blue shading, like a hand-drawn 64x64 RPG sprite upscaled with nearest neighbor, no smoothing, no frames, no cast shadows. EXACTLY 16 separate centered icons of the same character on transparent background arranged precisely into FOUR rows and FOUR columns, equal size cells, 25% of image width each, ALL frames contain whole body at SAME scale and same floor baseline, half a cell of transparent spacing between adjacent subjects. Don't draw any gridlines, no numbers, no letters. Four action cycles, one action per row with FOUR poses in time order from left to right.
ROW ONE: front view cute idle looking at us, 1 bright eyed upright smiling, 2 same breathing a bit lower, 3 same blink both eyes shut, 4 front smiling lifting flipper in wave.
ROW TWO: walking towards the RIGHT SIDE, four different successive phases of a side-view waddling bouncing walk cycle with flippers alternating in front, high then low then high then low. All four FACE RIGHT, no props.
ROW THREE: all four seated at same angle reading a LITTLE OPEN RED COOKBOOK in flippers, flip through a page, from left to right: looks down at open book, raises a page, page in mid flip, looks up over the book happily, tiny white paper visible.
ROW FOUR: all four angled toward screen RIGHT wearing hat and apron holding a long wooden kitchen spoon in flipper and stirring the same small red stockpot sitting on the ground to their right. Four moments of stirring, spoon raised, in pot at angle, vertical in pot, leaning toward pot.
Keep all body proportions, outlines, character design, eyes, apron, feet, proportions consistent from sprite to sprite. Give each frame enough transparent margins on ALL sides, no overlaps, absolutely no cropped content.
```

### 阿咩豹的第二组动作

参考第一组动作的透明图集。

```text
Use case: illustration-story. A brand new original transparent square PNG 4 x 4 game sprite atlas of this user's baby seal chef, exactly matching supplied character atlas reference, SAME chunky hand-made pixel art style, identical chubby ivory seal body, dark freckled gray moustache muzzle, small flippers, rosy blush, white chef toque with blue strip, blue apron with red heart patch. 16 separate full-body sprites with transparent margins on all sides, each centered in its own equal sized cell. Consistent scale and floor line, arranged precisely in FOUR rows by FOUR columns. NO shadows, NO background, NO letters, NO numbers, NO gridlines, do NOT include scenery or furniture. One animation per row, four successive poses left to right:
ROW 1: all four frames show full BACK VIEW of him facing straight away from the viewer gazing out at an imaginary window (do not draw window). Show only back of his white chef hat, round baby seal head, two blue apron straps tied in a large blue bow at back, tiny twin tail flippers. No face, no heart visible. Head tilts slightly from left, straight, right, straight.
ROW 2: BACK three-quarter view facing UP and to the RIGHT, reaching up with his right flipper to touch an imaginary high door handle and looking up, as if inspecting a fridge, raises one flipper higher and then lowers, small cheeks and tiny hint of face visible to right side, mostly back, big blue bow on his back. No door or fridge actually drawn.
ROW 3: facing LEFT sitting cozily warming up with a TEAL ceramic cocoa mug held with flippers; lifts mug to muzzle, sips with eyes closed, lowers mug, contented closed smile, in four variations.
ROW 4: front view smiling broadly holding a single large fresh orange carrot with green leaves, raising carrot up proudly in both flippers, tiny golden sparkles above, four poses with eyes open, shut, wink, eyes open.
Make the whole 4x4 grid a single square image, each sprite centered in its cell, leave consistent gaps between each frame, never overlap, clear transparent background. HD 2D warm pixel art outlines like reference.
```

### 肚皮移动、打盹、探头、抱食材

参考第一组阿咩豹透明图集。

```text
Use case: game asset. Draw ONE original transparent pixel art SPRITE SHEET, a strict, regular square 4x4 atlas. The supplied image is a style and character identity reference only. It's the user's own cute cream white round baby seal chef, gray double-lobed whisker muzzle dotted with dark freckles, dark button eyes, pink blush patches, a white puffy chef toque with a blue band, blue apron with a red heart and a bow behind. Preserve EXACT character design, color palette, cozy thick dark brown pixel outlines and soft pixel shading from reference. But replace ALL poses with the following NEW poses.
16 isolated separate figures. FOUR equal-sized cells per row and FOUR evenly spaced horizontal rows, no separators. One sprite centered in each cell with a clear transparent gutter on all sides. No cropping, no overlap. True transparent alpha outside all figures, no ground, shadows, text, or extra symbols. Make the four animation frames in each row variations of the same pose, consistent size, body proportions, view and costume within each row.
TOP ROW: four full-body frames of the same baby seal inchworm belly flop locomotion cycle in side profile FACING RIGHT. No feet, never standing. Long horizontal body with split tail flippers trailing LEFT and nose at RIGHT. Frame 1 lies stretched flat on belly like a real seal resting chin near ground. Frame 2 pushes up with its little flippers, back arched, tail tucks. Frame 3 springs forward in a playful curved banana shape, tummy down, nose high, tail raised, eyes smiling. Frame 4 belly landing low flippers out, eyes open. Empty hands.
ROW TWO: four views of SAME seal lying flat on tummy in three-quarter view towards viewer right, chin resting on crossed flippers, tail behind. (1) Sleepy half-closed eyes (2) yawning small open mouth (3) eyes closed contentedly asleep (4) still eyes closed asleep, chest lifts slightly with soft breath. No Zs, no props.
ROW THREE: same chef seal peeking straight at viewer over imaginary horizontal edge. Only chef hat, round head, muzzle and both cute paws visible gripping bottom in front of face, cutoff below paws. DO NOT DRAW THE EDGE. (1) curious looking up, (2) surprised eyes, (3) smile eyes closed (4) tilting head with one paw raised in greeting.
BOTTOM ROW: four full body sitting poses facing camera, as if HUGGING a small invisible object to the middle of blue apron, with paws cupped INWARDS at sides of an EMPTY SPACE on chest (we will add the small icon later). No food, no held objects. Eyes (1) open (2) blink (3) smiling (4) concerned eyebrows. Please keep the clear cell spacing.
```

### 晨光横屏

参考横屏木屋原画。

```text
Use case: precise lighting change on an existing 2D game background. Edit the supplied full-bleed landscape 16:9 kitchen pixel art to be the identical room in SUNLIT WINTER MORNING daylight. Match the EXACT original aspect ratio, perspective, colors of the furniture, composition, size and locations of every item including beams, red checked curtains, sage refrigerator, window and mullions, hearth, cabinet of jams, red pot, rug, foreground cookbook and vegetables. This is the morning version of the very same scene and clickable coordinate targets must match: do not move any furniture, zoom or crop anything or add objects, people or text. Still beautiful fine pixel-art texture, cozy vintage game diorama, glowing clean magical sunrise lighting. Make it clearly a NEW TIME OF DAY. Outside window bright fresh pale turquoise blue sky with sunny peach clouds, brilliant sparkling white snow on pine trees and the same village and snowy mountains bathed in a golden morning sun; inside turn OFF the little hanging string lights and star lamp, candles and reading lamp, keep a quiet small fire in the hearth. Bright warm soft diagonal golden SUNBEAMS streaming down from the high window through tiny floating sparkles, lighting up the rug, beautiful long soft sunlit window pane shadows across the wooden floor and highlights over furniture. Preserve the rich wood, clean crisp shading and saturated colors especially the reds. Luminous warm creamy winter sunshine and airy bakery feeling, avoid a washed-out veil or overexposure. NO characters, no writing, no additions or UI.
```

### 晨光竖屏

参考竖屏木屋原画。

```text
Use case: precise lighting change on an existing 2D game background. Edit the supplied full-bleed vertical portrait 9:16 kitchen pixel art to be the identical room in SUNLIT WINTER MORNING daylight. Match the EXACT original aspect ratio, perspective, colors of the furniture, composition, size and locations of every item including beams, red checked curtains, sage refrigerator, window and mullions, hearth, cabinet of jams, red pot, rug, foreground cookbook and vegetables. This is the morning version of the very same scene and clickable coordinate targets must match: do not move any furniture, zoom or crop anything or add objects, people or text. Still beautiful fine pixel-art texture, cozy vintage game diorama, glowing clean magical sunrise lighting. Make it clearly a NEW TIME OF DAY. Outside window bright fresh pale turquoise blue sky with sunny peach clouds, brilliant sparkling white snow on pine trees and the same village and snowy mountains bathed in a golden morning sun; inside turn OFF the little hanging string lights and star lamp, candles and reading lamp, keep a quiet small fire in the hearth. Bright warm soft diagonal golden SUNBEAMS streaming down from the high window through tiny floating sparkles, lighting up the rug, beautiful long soft sunlit window pane shadows across the wooden floor and highlights over furniture. Preserve the rich wood, clean crisp shading and saturated colors especially the reds. Luminous warm creamy winter sunshine and airy bakery feeling, avoid a washed-out veil or overexposure. NO characters, no writing, no additions or UI.
```

### 冰箱内侧

参考横屏木屋原画。

```text
Use case: pixel art game environment texture map. Make a perfect SQUARE texture atlas, one continuous edge-to-edge illustration consisting of exactly TWO equally sized tall rectangular halves side by side, each half width is 50%, each half ratio 1:2. We need the EMPTY INSIDE of an open 1950s Nordic sage green and cream vintage refrigerator. The supplied warm kitchen illustration is only a style reference, to match its detailed pixel art rendering of the little mint green refrigerator. Do NOT include any of the surrounding room, floor or wall here.
Orthographic straight front elevation, NO ANGLE and NO top of fridge visible, no outer door or exterior handle, no backdrop, no margins. Left half of the square, from x=0 all the way to x=50%: the INTERIOR CAVITY of the mint-green rounded retro fridge. Narrow enamel rim with warm light and dark pixel outlines, pale aqua and cool icy shadows inside, small glowing golden inner fridge light on a ribbed vent along the very top. FOUR empty ledges. A single tall frosty freezer compartment in top 40 percent with thick snow crystals and glass shelf floor at 40 percent height, then exactly THREE empty lower fridge shelves with their front edges aligned at 60%, 80% and bottom at 99%. Old-fashioned slightly frosted glass with beautiful white glints.
Right half of canvas, filling the x=50% to 100% region, front on orthographic view of the INNER face of the same matching sage / soft mint-green refrigerator door looking straight at it, insulated vintage molded enamel, grooves and three empty narrow inner condiment racks with a slender shiny chrome guardrail on each one. Reflected warm golden light from the right edge. These are two flat open faces side by side, as if FULLY opened 180 degrees. Absolutely NO food, NO drinks, no eggs, no bottles, no packaging, no produce, no writing or labels. No shadow outside the shapes, NO floor or negative space, contents reach all four edges. Exquisite crispy pixel art with tiny hand-placed highlights, strong interior depth, like a cozy 16-bit HD-2D kitchen.
```
