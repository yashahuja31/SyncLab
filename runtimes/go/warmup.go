// Imports the standard library packages most programs use, so the image's build cache holds them.
package main

import (
	"bufio"
	"container/heap"
	"container/list"
	"errors"
	"fmt"
	"math"
	"math/big"
	"math/rand"
	"os"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
)

func main() {
	_ = bufio.NewReader(os.Stdin)
	_ = heap.Init
	_ = list.New()
	_ = errors.New("")
	_ = math.Pi
	_ = big.NewInt(0)
	_ = rand.Int()
	_ = slices.Sort[[]int]
	_ = sort.Ints
	_ = strconv.Itoa(0)
	_ = strings.TrimSpace("")
	_ = time.Now()
	_ = unicode.IsDigit('0')
	fmt.Println()
}
