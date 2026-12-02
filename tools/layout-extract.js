const TREE_NODES_ = 0
    const TREE_NODES = [
      { i: 0, he: 'Malkuth',  zh: '王国', pillar: 'mid'   },
      { i: 1, he: 'Yesod',    zh: '基础', pillar: 'mid'   },
      { i: 2, he: 'Hod',      zh: '荣耀', pillar: 'left'  },
      { i: 3, he: 'Netzach',  zh: '胜利', pillar: 'right' },
      { i: 4, he: 'Tiferet',  zh: '美丽', pillar: 'mid'   },
      { i: 5, he: 'Gevurah',  zh: '严厉', pillar: 'left'  },
      { i: 6, he: 'Chesed',   zh: '慈悲', pillar: 'right' },
      { i: 7, he: 'Binah',    zh: '理解', pillar: 'left'  },
      { i: 8, he: 'Chokhmah', zh: '智慧', pillar: 'right' },
      { i: 9, he: 'Kether',   zh: '王冠', pillar: 'mid'   },
    ]

    // 视图宽度：固定 100 个用户单位。挑这个数是因为十进制好算。
    const TREE_W = 100
    const PILLAR_RATIO = { left: 0.21, mid: 0.5, right: 0.79 }
    function layoutTree(count, opts) {
      const o = opts || {}
      const rows = Math.max(1, Math.min(10, Math.floor(count || 0)))

      // 半径：视图宽固定 100，右侧栏 340px 宽时放大约 3.4 倍。
      // 6.2 在屏幕上直径约 42px——「一眼能点」的下限，再小就得拿鼠标戳。
      const radius = o.radius ?? 6.2

      // 字号全部相对半径给。这样改半径，标签和圈的关系不会乱。
      const font = {
        index: radius * 1.02,
        latin: radius * 0.74,
        latinLong: radius * 0.56,
        zh: radius * 0.7,
        conf: radius * 0.62,
      }

      // 标签基线在圈下方多少：要越过半径 + 半个字高，不然字压圈
      const labelGap = radius + font.latin * 1.25

      // 行高 = 相邻两行圆心距。
      // 上面一个节点的字底 + 一点呼吸 + 下面一个节点的半径。
      // 全部由字号算出来，所以字号变行高自动跟着变，标签不会压到下一行。
      const rowGap = o.rowGap ?? (labelGap + font.latin * 0.5 + radius + 4)

      // 画布高 = 上留白 + 下留白 + 中间的行
      const padTop = o.padTop ?? (radius + 3)
      const padBottom = o.padBottom ?? (labelGap + font.latin * 0.6)
      const height = Math.ceil(padTop + padBottom + (rows - 1) * rowGap)

      const xOf = function (pillar) {
        return TREE_W * (PILLAR_RATIO[pillar] ?? 0.5)
      }
      // 行 y：Malkuth（i=0）在最下，贴 padBottom；往上每行加 rowGap
      const yOf = function (i) {
        return height - padBottom - i * rowGap
      }

      const nodes = []
      for (let i = 0; i < rows; i++) {
        const meta = TREE_NODES[i]
        if (!meta) break
        nodes.push({
          i: i,
          he: meta.he,
          zh: meta.zh,
          pillar: meta.pillar,
          x: xOf(meta.pillar),
          y: yOf(i),
        })
      }

      // 三根柱子的实际 x，画竖线时直接用这份
      const pillars = ['left', 'mid', 'right'].map(xOf)

      return {
        nodes, rows, pillars,
        width: TREE_W, height, rowGap,
        font, radius, labelGap, padTop, padBottom,
      }
    }

module.exports = layoutTree