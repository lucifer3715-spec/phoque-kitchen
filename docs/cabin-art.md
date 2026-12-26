# 阿咩豹的雪地小木屋

[手机登录](./login-mobile.png) · [手机菜单](./menu-mobile.png) · [夜晚的厨房](./evening-mobile.png) · [想吃与买菜](./shopping-mobile.png) · [电脑双栏](./kitchen-desktop.png)

## 插画怎么用

- 设备当地时间早上 6 点到傍晚 6 点显示白天的厨房，其余时间点亮吊灯。打开厨房、更新菜单或从后台返回时会检查时段。
- 菜谱卡片和想吃清单共用缩略图。上传的成品照优先。缺少照片时优先使用手选插画，未手选时按菜名、主料和标签匹配。[食材与菜谱插画](./food-art.md) 介绍了如何选择和恢复自动配图。
- 38 张[木屋和菜谱插画](../public/icons/cabin/)、7 张[食材图集](../public/icons/food/)和 1 枚[紫色青萝卜图标](../public/icons/food/purple-radish.webp) 随安卓安装包分发。网页版在服务工作线程安装时缓存插画。替换资源时同步更新 `public/sw.js` 的 `SHELL_CACHE` 版本和文件列表。
- 厨房原画宽高比为 3∶1，海豹在横向约 59% 处。调整构图时请同时检查 `.cabin-host` 的点击位置、窄屏裁切和气泡。竖屏登录原画中海豹的下沿在高度约 53% 处。

## 插画生成记录

使用内置 imagegen 生成。封面和角色分别用一张图集绘制，按行从左到右拆分，角色保留透明背景。以下是所用的完整提示词。

### 横屏登录页

输出文件为 [`home.webp`](../public/icons/cabin/home.webp)。参考图为项目图标 `icon-192.png`。

```text
Use case: illustration-story. A full-bleed, widescreen landscape 16:9 storybook painting of a warm little log cabin in a snowy pine forest at blue hour, for the login page of a cozy shared recipe journal. Repaint the character from the app icon reference in a rich tactile gouache picture book style.
Carefully staged environmental illustration, Japanese children's book cover composition, no words. A lovely small Nordic wooden A-frame log cottage with a snow covered pitched roof, stone chimney trailing a ribbon of steam, warm glowing golden windows with gingham curtains, string of little golden lamps on eaves, wreath and a little lantern on wooden front door. Place the WHOLE cabin in the LEFT HALF, centered x=31% y=46%, from x=8 to 52% and y=18% to 68%, set among big soft snow drifts and tall pine trees. Curved stepping stone path in the snow. In the foreground at x=33%, y=73%, a cute chubby baby white harp seal from the app icon with little rounded eyebrows, smiling small gray speckled muzzle, rosy cheeks and shiny black eyes, wearing a warm red scarf and a little white chef hat, waving a flipper to welcome us home. Character should be about 19 percent of picture height. No human limbs or legs. A little wicker basket of food with bread sticks beside the seal. Snowflakes softly falling. A few tiny red berries and a lantern near the lower left edge. RIGHT HALF is quieter, peaceful snowy field edged by blue-green fir trees on far right, twilight sky with tiny glowing stars, leaving space for a future UI overlay. No typography, no lettering, no UI, no framing. Soft luminous lighting, golden warm light spilling over blue snow, cozy contrast. Fine hand-drawn dark warm brown contours and delicate colored pencil on watercolor paper texture with gouache paint, lovingly painted detail, cinematic, inviting, playful, serene.
```

### 竖屏登录页

输出文件为 [`portrait.webp`](../public/icons/cabin/portrait.webp)。参考图为横屏登录原画。

```text
Use case: illustration-story. Adapt the provided winter cottage illustration into a vertical 9:16 mobile wallpaper, full bleed. Preserve the same Japanese watercolor gouache style, exact adorable seal character with red scarf, little white chef hat, blue apron and basket, cozy lit log cabin and snowy forest. Center the cabin and the welcoming seal horizontally in the upper half. Keep the roof at y=7%, cabin base at y=39%, seal face at y=45% and seal bottom at y=56%. Snow-covered pine trees frame the sides. Little yellow lantern left of the basket. Leave the entire bottom 42% as gently painted empty blue-white snow with a winding stepping stone path, a few pine branches and red berries JUST at the very edges. A login form will be overlaid later. The entire seal and basket MUST sit above the bottom 42% empty snow. Rich blue twilight sky, warm golden cabin light across the snow, cheerful and inviting. No writing, no border, no graphics, no text.
```

### 白天的厨房

输出文件为 [`kitchen.webp`](../public/icons/cabin/kitchen.webp)。参考图为项目图标 `icon-192.png`。

```text
Use case: illustration-story. A beautiful VERY WIDE 3:1 panoramic hand-painted children's picture book illustration, full bleed, for the panoramic header of the cozy recipe app of a couple. Input: use the attached app icon only as the character identity reference. Repaint this adorable baby white harp seal chef in a warm finely textured gouache illustration. No icons, frames, graphics or text.
COMPOSITION is critical: a long, WIDE level view straight on at counter height into a cozy alpine log cabin kitchen in winter. We will crop to the CENTRAL HALF of the image HEIGHT for a very slender, 6:1 header. ALL key objects concentrated in a horizontal strip from y=25% to y=75%. At x=60%, y=50%, place a single very cute chubby round white baby harp seal chef with a small fluffy chef hat and sky blue apron, little rounded eyebrows and gleaming black eyes, happy smiling little gray whisker muzzle and warm pink cheeks, facing us directly. It is stirring a steaming terracotta RED enamel cooking pot with a wooden spoon held in its flipper, behind a long wooden kitchen counter. Entire seal including hat fits between y=26% and y=71%, a medium size character. Place the pot just to the RIGHT of the chef. To the LEFT of the chef, at 30%-49% width and 42-58% height, keep quiet unfussy background for a future speech bubble, draw no bubble. A loaf of bread and tomatoes on a chopping board on the counter to the left.
Fill the width with a richly illustrated cozy kitchen, daylight on honey colored oak, left and right edges beautiful still life details: shelves of pottery, hanging copper pans, trailing green plants, pottery with wooden tools, glowing hanging pendant lamp, red-and-cream gingham curtain, a big wooden window directly behind the chef with a snow-covered evergreen forest, soft blue mountain snowy landscape and a tiny lit cottage. Top and bottom quarters are extra wall and counter front for cropping. Lovely morning sun glowing through window. Professional Japanese storybook gouache and colored pencil, gently imperfect soft ink outlines, soft paint shading and highlights, handcrafted watercolor paper texture, muted warm chestnut wood, apricot, pine green, pale wintry blue, cream white, cheerful pops of red. Calm with clear silhouettes, expressive kawaii character. No letters, no signs, no borders, no other characters, no watermarks.
```

### 晚上的厨房

输出文件为 [`evening.webp`](../public/icons/cabin/evening.webp)。参考图为白天的厨房原画。

```text
Use case: lighting-weather. Edit the provided wide kitchen illustration. Create an evening variant of this EXACT same painted book spread. Keep 3:1 aspect ratio. Change only the lighting, time of day and weather. Preserve every object, character, pose, facial expression, outlines, watercolor texture and especially original composition and scale perfectly, including the red stew pot and little seal. No zoom, no crop, no shifts. The view through the windows is now a beautiful starry winter night, deep dusky indigo blue sky, pale snow softly falling outside, warm amber glowing tiny cottage windows. The hanging brass lamp on the right is lit and softly illuminates the kitchen, casting honey colored light on the cozy rich chestnut cabin and soft warm highlights on its utensils and seal. Interior remains bright and inviting, white chef hat and white fur, a cheerful healthy warm glow, clear contrast, soft shadows, curls of luminous steam rising over the pot. Do not darken the whole picture or change the shapes. No letters, no dialogue bubble, no new decorations, no watermark.
```

### 六种菜谱封面

输出文件为 [`dish-stew.webp`](../public/icons/cabin/dish-stew.webp)、[`dish-rice.webp`](../public/icons/cabin/dish-rice.webp)、[`dish-soup.webp`](../public/icons/cabin/dish-soup.webp)、[`dish-noodles.webp`](../public/icons/cabin/dish-noodles.webp)、[`dish-greens.webp`](../public/icons/cabin/dish-greens.webp)、[`dish-kitchen.webp`](../public/icons/cabin/dish-kitchen.webp)。未使用参考图。

```text
Use case: illustration-story. A single 2:1 landscape full-bleed illustrated food texture atlas. An exact strict rectangular grid of THREE columns by TWO rows, six equal 4:3 landscape illustrations, all touching edge-to-edge. Each panel is its own complete little food still-life, no gap, no borders, no labels or lettering. Style: beautiful Japanese children's cookbook, incredibly appetizing finely detailed hand-painted gouache and watercolor drawings with soft warm brown contour lines, textured paper, tiny bright highlights, warm cheerful daylight. Cozy rustic cabin kitchen food. Gently elevated 3/4 view, large central dish filling 75-80 percent width of each panel. Clear silhouette on tidy pastel painted background with a corner of checkered napkin, wooden spoon, scattered fresh herbs or small vegetables as accents. Steam in delicate white curling lines. Each dish is centered and fits with a little breathing room on ALL sides inside its cell.
Top row left: Hungarian beef goulash with chunks of beef, carrot and potato in a red enamel stew pot with two handles, sprig of parsley, on a warm honey wood table, red gingham cloth. Top row center: Chinese tomato beef and scrambled egg rice bowl, white bowl with thin blue stripes, fluffy yellow scrambled eggs, bright red chunks of tomato, thin beef slices, scallions, chopsticks at side, on a pale sage green check cloth. Top row right: golden pumpkin cream soup with white cream spiral, tiny green parsley in a pretty duck egg blue handled bowl on a warm butter yellow tabletop, a cut piece of pumpkin and a small piece of bread nearby.
Bottom row left: A bowl of Chinese noodles with bok choy and a halved soft boiled egg, on a pale sky blue table, chopsticks. Bottom row center: A plate of freshly stir fried vibrant leafy greens with mushrooms, slices of carrot and garlic on a pale green checked napkin on an oak counter. Bottom row right: A charming ivory lidded casserole with a knob on top, painted with tiny red hearts, stovetop steam, fresh vegetables and a wooden spoon, on a peach and white checkered table.
Six different perfect equally sized panels, image is 3 columns by 2 rows. No people, no animals, no words, no diagrams, no graphics.
```

### 阿咩豹的四个动作

输出文件为 [`book.webp`](../public/icons/cabin/book.webp)、[`heart.webp`](../public/icons/cabin/heart.webp)、[`fridge.webp`](../public/icons/cabin/fridge.webp)、[`basket.webp`](../public/icons/cabin/basket.webp)。参考图为项目图标 `icon-192.png`。

```text
Use case: illustration-story. A SQUARE transparent PNG sticker sheet for a cozy recipe journal app, with four separate spot illustrations precisely laid out as 2 columns x 2 rows. IMPORTANT: transparent empty background, no white sticker outline, no grids, no text of any kind. Each of the four illustrations needs generous TRANSPARENT margin on all sides so it is completely inside its own square quadrant. Use the attached seal icon as character design reference only. Repaint in a Japanese children's storybook watercolor and gouache style with soft brown thin sketchy outlines, fine colored pencil and visible watercolor paper grain.
Same adorable round fluffy white baby harp seal chef in all 4 poses, with a small puffy white chef toque, tiny bean eyebrows, shiny bright black eyes, rosy cheeks, small gray dotted muzzle, cute happy expressions, little flippers, a sky blue apron.
Top left: seal curiously reading a big OPEN terracotta red recipe book, little wooden spoon, two little golden sparkles. Top right: seal with eyes closed smiling holding a plush red heart against its chest with two flippers, two tiny floating red hearts. Bottom left: seal peeking playfully from behind an open small mint green retro fridge with jars and a carrot inside. Bottom right: seal happily hugging a woven shopping basket with a baguette and fresh greens. Very subtle little dab of warm shadow underneath each. Lovely rich and warm earthy paint colors. A centered separate character in each quadrant at equal scale. Not vector or 3d. No lettering.
```
