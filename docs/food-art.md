# 阿咩豹的食材与菜谱插画

[本次新增的 33 枚图标](./added-library.png) · [113 枚食材图标](./food-library.png) · [30 款菜谱封面](./dish-library.png) · [电脑菜单](./food-desktop.png)

<p align="center">
  <img src="./fridge-food.png" width="30%" alt="冰箱里不同食材的插画">
  <img src="./food-icons-mobile.png" width="30%" alt="手选冰箱食材图标">
  <img src="./cover-picker-mobile.png" width="30%" alt="主厨模式手选菜谱封面">
</p>

## 使用方法

- 在冰箱或好物编辑页输入名称，名称框右上方会显示预览。点「挑选图标」可在八组图标中手选。在「根茎菌菇」中可以找到紫色的冰激凌萝卜。「冰激凌萝卜」和「冰淇淋萝卜」两种拼法都能自动匹配。再次打开后，点「恢复自动」即可取消手选。
- 在主厨模式中输入菜名，预览会随菜名、主料和分类标签更新。点「挑选插画」可以指定封面。上传照片后优先展示照片，移除照片后可继续用插画。
- 自动匹配只用于显示，可能无法识别品牌或家里的叫法。食材的温区、分类、保鲜期、出入库和统计仍按原规则处理。

## 存储和资源

旧记录没有插画编号时自动匹配，无需转换或重新导入。手选后，菜谱使用可选字段 `coverId`，好物、冰箱食材和相应出库记录使用可选字段 `iconId`。备份只增加手选编号。用户上传的照片仍由原有图文备份功能管理。

[图标和匹配规则](../public/js/food-icons.js) 使用 7 张透明 WebP 图集，单张 512 × 512，按从左到右、从上到下的顺序排列 16 格。紫色青萝卜单独保存为 256 × 256 的透明 WebP。挑选面板按食材分组，布局顺序由 FOOD_ICON_GROUPS 控制。请保持各图集内的编号和顺序稳定。[封面编号](../public/js/covers.js) 对应 [菜谱匹配规则](../public/js/menu.js) 及文件名 `public/icons/cabin/dish-<编号>.webp`。添加资源时更新 [离线缓存清单和版本](../public/sw.js)，再运行 `npm test`。

## 生成记录

以下插画使用内置 imagegen 生成。食材图标保留透明背景，菜谱插画按格分别输出。最初六款封面和木屋场景的提示词见[木屋插画记录](./cabin-art.md)。

### 菌菇和时蔬

输出文件为 [harvest.webp](../public/icons/food/harvest.webp)。

```text
Use case: illustration-story. A square 4 by 4 sprite sheet of SIXTEEN isolated hand-painted little food icons for a cozy Chinese family cookbook. Transparent PNG background. EXACTLY 4 columns by 4 rows. Place each separate icon precisely at the CENTER of its equal square cell, with transparent margin on ALL sides, no touching, no overlaps. Imaginary center lines x and y 12.5%, 37.5%, 62.5%, 87.5%. Each object uses about 69% of its cell, similar scale throughout. Simple chunky brightly colored silhouettes, rich watercolor and gouache, soft warm dark brown hand-drawn outline around every object, few lively colored-pencil details, little creamy highlights, charming Japanese illustrated picture book. Legible when reduced to tiny size. Slight 3/4 natural view. NEVER draw cell outlines, borders, stickers, swatches, frames, letters, symbols, labels, faces, cast shadows or backgrounds, just individual colored objects on transparency. No plates or props unless specified.
Draw the following 16 different icons in exact order from left to right, top to bottom.
Row 1: three ruffled curled Chinese black wood ear fungi, dark glossy near-black with chestnut edges | a pair of ivory king oyster mushrooms with very stout white stems and tiny tan caps | a cluster of layered gray-brown fan-shaped oyster mushrooms | one bunch of very thin white enoki mushrooms with tiny round cream caps
Row 2: a clump of dark honey-brown shimeji mushrooms with tall slim stems and small caramel caps | a whole Chinese napa cabbage with crinkled pale yellow green leaves and thick white ribs | a small handful of thin, curling white bean sprouts with golden yellow soybean heads | three stout short white peanut sprouts with large rosy pink split peanut heads
Row 3: one ivory white cauliflower crown framed by two green leaves | one smooth light green zucchini with two ivory-centered round slices | flowering Chinese choy sum with thin green stalks, oval green leaves and a few tiny bright yellow flowers | small bunch of dark green arrow-shaped spinach leaves with slender stems joined at a pink-red root end
Row 4: one conical bamboo shoot in layered tan husk with a creamy yellow cut piece | a small group of long flat green string beans | an elongated ridged dark green Chinese loofah squash with a cut piece showing its pale star-edged interior | short bundle of thin fresh green asparagus spears with pointed tips
```

### 鲜食和干货

输出文件为 [market.webp](../public/icons/food/market.webp)。

```text
Use case: illustration-story. A square 4 by 4 sprite sheet of SIXTEEN isolated hand-painted little food icons for a cozy Chinese family cookbook. Transparent PNG background. EXACTLY 4 columns by 4 rows. Place each separate icon precisely at the CENTER of its equal square cell, with transparent margin on ALL sides, no touching, no overlaps. Imaginary center lines x and y 12.5%, 37.5%, 62.5%, 87.5%. Each object uses about 69% of its cell, similar scale throughout. Simple chunky brightly colored silhouettes, rich watercolor and gouache, soft warm dark brown hand-drawn outline around every object, few lively colored-pencil details, little creamy highlights, charming Japanese illustrated picture book. Legible when reduced to tiny size. Slight 3/4 natural view. NEVER draw cell outlines, borders, stickers, swatches, frames, letters, symbols, labels, faces, cast shadows or backgrounds, just individual colored objects on transparency. No plates or props unless specified.
Draw the following 16 different icons in exact order from left to right, top to bottom.
Row 1: three tiny whole green brussels sprouts, one cut in half | a half of round purple cabbage showing wavy white vein patterns | round deep burgundy beetroot with very short magenta stalks and two green leaves | a few wrinkled dark red Chinese dried jujube dates
Row 2: two golden wheat ears and a small heap of tan wheat kernels | small pile of white shelled pumpkin seeds with a few flat green kernels | three golden round Chinese mung bean fritter patties, one broken showing soft yellow-green inside | a bundle of pale golden-yellow Chinese dried bean curd sticks (yuba), long wrinkled folded tofu skin strips
Row 3: two plump chicken wing mid-joints lightly golden tan, distinct wing shape | two raw crosscut pink pork marrow bones showing a white ring of bone with red center | two peeled curled pale pink shrimp meat pieces without head shell or tail | a small olive-gray Chinese softshell turtle viewed from above at 3/4 angle with flat smooth oval green shell, tiny feet and extended long pointed snout, neutral naturalistic ingredient illustration
Row 4: a single transparent water bottle with sky blue cap and pale blue highlights, no label | a small pile of crimson Sichuan peppercorn husks with a few black seed centers | three dried olive-green bay leaves arranged in a small fan | a short round off-white ceramic rice wine flask with a vermilion red cloth stopper tied on the narrow neck, no label
```

### 冰激凌萝卜

输出文件为 [purple-radish.webp](../public/icons/food/purple-radish.webp)。

```text
Use case: illustration-story. A single isolated, beautiful miniature hand-painted food icon for a cozy Chinese family cookbook. A Chinese PURPLE ICE CREAM RADISH (紫色青萝卜). A plump elongated cylindrical purple Chinese daikon radish with a slightly tapered root and short tail, shown on a diagonal, root tip at the lower left. Deep violet-purple skin covering most of the radish with a little fresh green near its shoulder, a short tuft of three crisp green leaves at upper right. A single round slice leans against its side showing a vivid purple rim and a lavender-purple interior with delicate lighter radial marbling. Keep the slice close so the whole picture is one compact icon. This is a real vegetable, no ice cream, no desserts. Simple chunky rich silhouette. Bright watercolor and gouache, warm dark brown hand-drawn fine contours around the whole object, colored pencil accents, little creamy highlights. Charming Japanese picture-book kitchen illustration, clear even at 32px. Center it in a square transparent PNG with breathing space all around. No text, symbols, border, stickers, plate, props, cast shadows, faces or background.
```

### 肉类、蛋和海鲜

输出文件为 [proteins.webp](../public/icons/food/proteins.webp)。

```text
Use case: illustration-story. A square 4 by 4 sprite sheet of SIXTEEN isolated hand-painted little food icons for a cozy Chinese family cookbook. Transparent PNG background. EXACTLY 4 columns by 4 rows. Place each separate icon precisely at the CENTER of its equal square cell, with transparent margin on ALL sides, no touching, no overlaps. Imaginary center lines x and y 12.5%, 37.5%, 62.5%, 87.5%. Each object uses about 69% of its cell, similar scale throughout. Simple chunky brightly colored silhouettes, rich watercolor and gouache, soft warm dark brown hand-drawn outline around every object, few lively colored-pencil details, little creamy highlights, charming Japanese illustrated picture book. Legible when reduced to tiny size. Slight 3/4 natural view. NEVER draw cell outlines, borders, stickers, swatches, frames, letters, symbols, labels, faces, cast shadows or backgrounds, just individual colored objects on transparency. No plates or props unless specified.
Draw the following 16 different icons in exact order from left to right, top to bottom.
Row 1: a fresh red marbled beef steak | a striped slab of pink pork belly | three meaty pork ribs together with white bone tips | two small lamb chops with curved bone handles
Row 2: a juicy golden chicken drumstick | a glossy roast Peking duck | two fresh eggs, one creamy white and one brown | two short linked reddish sausages
Row 3: a whole silvery blue fish with tail and fins | a single curved orange prawn | a bright orange-red crab | a little whole white pink squid
Row 4: a scallop in its open fluted shell | a single slab of orange salmon with silver skin | three small browned meatballs | a pink cut ham with rosy slices
```

### 蔬菜和菌菇

输出文件为 [garden.webp](../public/icons/food/garden.webp)。

```text
Use case: illustration-story. A square 4 by 4 sprite sheet of SIXTEEN isolated hand-painted little food icons for a cozy Chinese family cookbook. Transparent PNG background. EXACTLY 4 columns by 4 rows. Place each separate icon precisely at the CENTER of its equal square cell, with transparent margin on ALL sides, no touching, no overlaps. Imaginary center lines x and y 12.5%, 37.5%, 62.5%, 87.5%. Each object uses about 69% of its cell, similar scale throughout. Simple chunky brightly colored silhouettes, rich watercolor and gouache, soft warm dark brown hand-drawn outline around every object, few lively colored-pencil details, little creamy highlights, charming Japanese illustrated picture book. Legible when reduced to tiny size. Slight 3/4 natural view. NEVER draw cell outlines, borders, stickers, swatches, frames, letters, symbols, labels, faces, cast shadows or backgrounds, just individual colored objects on transparency. No plates or props unless specified.
Draw the following 16 different icons in exact order from left to right, top to bottom.
Row 1: one plump red tomato with green stem | two golden potatoes with brown spots | a bright orange whole carrot with green leaves | a plump purple onion cut in half with concentric rings
Row 2: fresh Chinese leafy green bok choy | a round head of pale green cabbage | one dark green broccoli crown | a pair of brown shiitake mushrooms, star cut on cap
Row 3: a dark green cucumber with two cut rounds | a shiny long purple eggplant | two curved red chili peppers | a green bell pepper
Row 4: an ear of yellow corn partly in green husk | an orange pumpkin wedge with green rind | a white daikon radish with short green leaves | open green pea pod with small peas
```

### 水果

输出文件为 [fruit.webp](../public/icons/food/fruit.webp)。

```text
Use case: illustration-story. A square 4 by 4 sprite sheet of SIXTEEN isolated hand-painted little food icons for a cozy Chinese family cookbook. Transparent PNG background. EXACTLY 4 columns by 4 rows. Place each separate icon precisely at the CENTER of its equal square cell, with transparent margin on ALL sides, no touching, no overlaps. Imaginary center lines x and y 12.5%, 37.5%, 62.5%, 87.5%. Each object uses about 69% of its cell, similar scale throughout. Simple chunky brightly colored silhouettes, rich watercolor and gouache, soft warm dark brown hand-drawn outline around every object, few lively colored-pencil details, little creamy highlights, charming Japanese illustrated picture book. Legible when reduced to tiny size. Slight 3/4 natural view. NEVER draw cell outlines, borders, stickers, swatches, frames, letters, symbols, labels, faces, cast shadows or backgrounds, just individual colored objects on transparency. No plates or props unless specified.
Draw the following 16 different icons in exact order from left to right, top to bottom.
Row 1: one red apple with a single leaf | bunch of yellow bananas | a golden Asian pear | mandarin orange with one leaf
Row 2: a lemon cut in half | a bunch of purple grapes | several round blueberries | two red strawberries
Row 3: a wedge of watermelon | pink peach with a leaf | a golden mango cut in a checkerboard pattern | avocado half with a big brown stone
Row 4: whole golden pineapple with leaves | pair of red cherries connected by stems | halved green kiwi | pink dragon fruit with white speckled flesh
```

### 主食、奶制品和饮品

输出文件为 [staples.webp](../public/icons/food/staples.webp)。

```text
Use case: illustration-story. A square 4 by 4 sprite sheet of SIXTEEN isolated hand-painted little food icons for a cozy Chinese family cookbook. Transparent PNG background. EXACTLY 4 columns by 4 rows. Place each separate icon precisely at the CENTER of its equal square cell, with transparent margin on ALL sides, no touching, no overlaps. Imaginary center lines x and y 12.5%, 37.5%, 62.5%, 87.5%. Each object uses about 69% of its cell, similar scale throughout. Simple chunky brightly colored silhouettes, rich watercolor and gouache, soft warm dark brown hand-drawn outline around every object, few lively colored-pencil details, little creamy highlights, charming Japanese illustrated picture book. Legible when reduced to tiny size. Slight 3/4 natural view. NEVER draw cell outlines, borders, stickers, swatches, frames, letters, symbols, labels, faces, cast shadows or backgrounds, just individual colored objects on transparency. No plates or props unless specified.
Draw the following 16 different icons in exact order from left to right, top to bottom.
Row 1: steamed white rice in a little blue patterned bowl | brown paper sack with white flour overflowing and wheat ears | a tied bundle of golden dried noodles | loaf of fresh sliced bread
Row 2: two plump pleated Chinese dumplings | a single white steamed bao bun with pleated top | a block of white tofu cut into cubes with a tiny green garnish | clear glass bottle of white milk with blue lid
Row 3: yellow Swiss cheese wedge | block of golden butter in partially opened foil | a yogurt cup with small spoon | a slice of strawberry shortcake
Row 4: a brown cup of hot coffee | a pale green cup of tea with single green leaf | a glass of orange juice with a straw | a cone of two pastel scoops of ice cream
```

### 调味和干货

输出文件为 [pantry.webp](../public/icons/food/pantry.webp)。

```text
Use case: illustration-story. A square 4 by 4 sprite sheet of SIXTEEN isolated hand-painted little food icons for a cozy Chinese family cookbook. Transparent PNG background. EXACTLY 4 columns by 4 rows. Place each separate icon precisely at the CENTER of its equal square cell, with transparent margin on ALL sides, no touching, no overlaps. Imaginary center lines x and y 12.5%, 37.5%, 62.5%, 87.5%. Each object uses about 69% of its cell, similar scale throughout. Simple chunky brightly colored silhouettes, rich watercolor and gouache, soft warm dark brown hand-drawn outline around every object, few lively colored-pencil details, little creamy highlights, charming Japanese illustrated picture book. Legible when reduced to tiny size. Slight 3/4 natural view. NEVER draw cell outlines, borders, stickers, swatches, frames, letters, symbols, labels, faces, cast shadows or backgrounds, just individual colored objects on transparency. No plates or props unless specified.
Draw the following 16 different icons in exact order from left to right, top to bottom.
Row 1: a whole garlic bulb with a loose clove | a knobby root of ginger | two bright green spring onions with white roots tied in a bundle | a bunch of cilantro herbs
Row 2: a little salt shaker with white salt metal top | three white sugar cubes | two pieces of brown star anise and a cinnamon stick | small clear jar filled with red chili powder and cork lid
Row 3: a traditional brown soy sauce bottle with a red cap and plain cream label | a glass cruet full of golden cooking oil | dark vinegar in a round black ceramic flask with a red stopper | a jar of thick red sauce with red gingham lid
Row 4: a glass jar of amber honey with a little wooden dipper | three peanuts in and out of shells | small pile of adzuki beans and soybeans | three flat sheets of dark olive green nori seaweed
```

### 家常菜和汤锅

输出到 [cabin](../public/icons/cabin/) 目录，封面编号依次为 `pork`、`ribs`、`chicken`、`beef`、`fish`、`shrimp`、`tofu`、`egg`、`braise`、`hotpot`、`salad`、`mushroom`。

```text
Use case: illustration-story. Make ONE landscape 4:3 food art atlas with precisely TWELVE equally sized square illustrated panels in a rigid 4 COLUMN × 3 ROW rectangular grid. The attached single dish picture is ONLY a reference for illustration style and angle. No repeated dishes. All panels touch edge to edge with perfectly straight divisions, NO margins, gutters, borders, text, letters, watermarks or logos. Each square must be an independent and complete slightly overhead tabletop still-life, a single dish centered, filling 82 percent width, with its food fully within the middle 75% of the cell vertically. Match the reference: beautifully appetizing Japanese children's cookbook, richly detailed hand-painted gouache, watercolors, pencil brown shadows and warm ink outlines, tiny white glistening highlights. Cozy sunny oak dining table with different pastel-colored gingham napkins (sky blue, sage green, butter yellow, blush peach, red) in each close-up and one or two small ingredient accents at the corners. The plates should all feel distinct and inviting.
Each row must contain exactly four different images from left to right.
Row 1: Chinese red braised pork belly cubes with bok choy on a cream plate | glossy sweet and sour pork spare ribs sprinkled with sesame and scallions | golden brown roasted chicken wings on an oval plate | stir fried sliced beef with green and red bell pepper strips and onions on a blue rim plate
Row 2: a whole steamed sea bass in soy sauce topped with scallion strips on oval china | a plate of orange garlic prawns with shells and lemon wedge | spicy mapo tofu, bright red chili oil and white cubes of tofu in a blue and white Chinese bowl | fluffy yellow scrambled eggs stir fried with red tomato wedges on a white plate, no rice
Row 3: a pot of light clear Chinese chicken broth with corn, carrots and pork ribs | bubbling red Sichuan hotpot with lotus root, thin beef rolls and greens in metal pot | colorful fresh cucumber salad with smashed cucumber pieces, crushed garlic and chili | stir fried brown shiitake and white sliced mushrooms in a small earthenware bowl
```

### 主食、点心和饮品

输出到 [cabin](../public/icons/cabin/) 目录，封面编号依次为 `dumplings`、`bao`、`wonton`、`porridge`、`friedrice`、`pasta`、`curry`、`pancake`、`bread`、`cake`、`sweet`、`drink`。

```text
Use case: illustration-story. Make ONE landscape 4:3 food art atlas with precisely TWELVE equally sized square illustrated panels in a rigid 4 COLUMN × 3 ROW rectangular grid. The attached single dish picture is ONLY a reference for illustration style and angle. No repeated dishes. All panels touch edge to edge with perfectly straight divisions, NO margins, gutters, borders, text, letters, watermarks or logos. Each square must be an independent and complete slightly overhead tabletop still-life, a single dish centered, filling 82 percent width, with its food fully within the middle 75% of the cell vertically. Match the reference: beautifully appetizing Japanese children's cookbook, richly detailed hand-painted gouache, watercolors, pencil brown shadows and warm ink outlines, tiny white glistening highlights. Cozy sunny oak dining table with different pastel-colored gingham napkins (sky blue, sage green, butter yellow, blush peach, red) in each close-up and one or two small ingredient accents at the corners. The plates should all feel distinct and inviting.
Each row must contain exactly four different images from left to right.
Row 1: a circular plate of pleated Chinese steamed jiaozi dumplings with dipping sauce | fluffy white baozi buns in a round bamboo steamer | wontons in clear soup in a white porcelain bowl | a rustic cream bowl of Chinese white rice porridge garnished with scallion, lean meat and century egg
Row 2: firmly domed fried rice with yellow egg, green peas, diced carrot and shrimp | Italian spaghetti bolognese topped with fresh basil and grated cheese | Japanese yellow curry with chicken potato carrot and white rice side by side | a plate of triangular slices cut from flaky crispy Chinese scallion pancakes
Row 3: thick toasted slices of golden bread with pat of butter, little jam jar in background | strawberry shortcake with fresh cream and whole strawberries on a pale pink saucer | a bowl of sweet red bean soup with little round white rice balls | tall glass of fresh orange tea with ice lemon mint and straw
```
