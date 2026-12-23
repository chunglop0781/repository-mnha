local({
  m <- new.env()
  m$view <- 0L
  out <- function(type, body) {
    m$view <- m$view + 1L
    writeLines(body, sprintf("/tmp/mnha/%03d.%s", m$view, type), useBytes = TRUE)
  }
  dir.create("/tmp/mnha", showWarnings = FALSE)
  dir.create("/tmp/work", showWarnings = FALSE)
  setwd("/tmp/work")
  options(mc.cores = 1L)   # WebAssembly không fork được: mclapply chạy tuần tự
  # webR tắt sẵn bộ biên dịch bytecode: đệ quy chỉ được vài trăm tầng. Bật lại như R trên máy tính
  # (tong(2000) chạy được, vòng lặp cũng nhanh hơn) rồi dùng giới hạn mặc định của R là 5000
  compiler::enableJIT(3L)
  options(expressions = 5000L)

  # Cắt dòng theo số cột của srcref (tab nhảy tới bội số 8). Không dùng as.character(srcref):
  # trong webR vị trí byte của dòng có tiếng Việt bị sai nên lệnh in lại bị lẫn câu sau.
  by_col <- function(line, from, to) {
    ch <- strsplit(line, "")[[1]]
    col <- Reduce(function(k, c) if (c == "\t") (k %/% 8 + 1) * 8 else k + 1, ch, 0, accumulate = TRUE)[-1]
    paste(ch[col >= from & col <= to], collapse = "")
  }

  # Chạy từng câu lệnh như bôi đen rồi Ctrl+Enter trong RStudio: lỗi 1 câu vẫn chạy tiếp
  # Mỗi lần chạy, webR mở một thiết bị đồ hoạ mới: dựng lại hình đang vẽ để abline(), lines(),
  # legend(), par(mfrow=) ở lần chạy sau vẫn tác dụng như trong RStudio
  m$plot <- m$par <- NULL
  m$restore <- function() {
    if (grDevices::dev.cur() == 1L) return(invisible(FALSE))
    grDevices::dev.control("enable")
    if (!is.null(m$par)) graphics::par(m$par)
    if (is.null(m$plot)) return(invisible(FALSE))
    !inherits(try(grDevices::replayPlot(m$plot), silent = TRUE), "try-error")
  }
  m$keep <- function() {
    if (grDevices::dev.cur() == 1L) { m$plot <- m$par <- NULL; return(invisible()) }
    p <- grDevices::recordPlot()
    m$plot <- if (length(p[[1]])) p
    m$par <- if (is.null(m$plot)) graphics::par(c("mfrow", "mar", "oma"))   # chưa vẽ gì: chỉ giữ bố cục
    invisible()
  }

  # webR ghi sai vị trí byte trong srcref khi dòng có tiếng Việt, nên in hàm ra bị lẫn chữ phía sau:
  # tính lại byte từ số cột (vốn đúng)
  fix_ref <- function(s) {
    ch <- strsplit(attr(s, "srcfile")$lines[c(s[1], s[3])], "")
    bytes <- function(line, keep) {
      col <- Reduce(function(k, c) if (c == "\t") (k %/% 8 + 1) * 8 else k + 1, line, 0, accumulate = TRUE)[-1]
      sum(nchar(line[keep(col)], "bytes"))
    }
    x <- unclass(s)
    x[2] <- bytes(ch[[1]], function(col) col < s[5]) + 1L
    x[4] <- bytes(ch[[2]], function(col) col <= s[6])
    class(x) <- "srcref"
    x
  }
  # ---- Gỡ lỗi: browser() / debug() ----
  # webR không chạy được trình gỡ lỗi sẵn có của R, nên tự làm: R đứng chờ (hàm nội bộ Module.webr.readConsole, đã thử với webR 0.6.1)
  # trong khi rStudio.js nhận lệnh từ ô Console. Cần trang cô lập origin (SharedArrayBuffer).
  m$can_ask <- FALSE
  m$current <- ""
  js_string <- function(x) {
    x <- gsub("\\", "\\\\", x, fixed = TRUE)
    x <- gsub("\"", "\\\"", x, fixed = TRUE)
    x <- gsub("\n", "\\n", x, fixed = TRUE)
    paste0("\"", gsub("[[:cntrl:]]", " ", x), "\"")
  }
  # Đang dừng: đưa ngay những gì đã in / vẽ ra trang (bình thường webR chỉ trả về khi chạy xong).
  # Output nằm trong biến `out` của webr::eval_r, mỗi dòng là một CHARSXP nên phải serialize mới lấy được chữ
  m$sent <- 0L
  m$canvases <- integer()
  chars <- function(x) {
    r <- serialize(x, NULL, xdr = FALSE)
    enc <- readBin(r[15:18], "integer", size = 4L, endian = "little")
    s <- rawToChar(r[-seq_len(18L + enc + 8L)])
    Encoding(s) <- "UTF-8"
    s
  }
  esc <- function(x) {
    for (p in list(c("\\", "\\\\"), c("\"", "\\\""), c("\n", "\\n"), c("\r", "\\r"), c("\t", "\\t"),
                   c("\f", "\\f"), c("\002", "\\u0002"), c("\003", "\\u0003")))
      x <- gsub(p[1], p[2], x, fixed = TRUE)
    paste0("\"", gsub("[[:cntrl:]]", " ", x), "\"")
  }
  flush_out <- function() {
    for (k in rev(seq_len(sys.nframe()))) {
      f <- sys.frame(k)
      if (!exists("efun", f, inherits = FALSE) || !exists("out", f, inherits = FALSE)) next
      o <- get("out", f)
      if (o$n <= m$sent) return(invisible())
      items <- vapply((m$sent + 1L):o$n, function(i) {
        e <- o$vec[[i]]
        if (!e$type %in% c("stdout", "stderr")) return("")
        paste0("{\"type\":\"", e$type, "\",\"data\":", esc(chars(e$data)), "}")
      }, "")
      webr::eval_js(paste0("Module.webr.channel.write({type:'mnha-out',data:[", paste(items[nzchar(items)], collapse = ","), "]});0"))
      m$sent <- o$n + 0L   # +0L: C tăng o$n tại chỗ, phải chép ra giá trị riêng
      return(invisible())
    }
  }
  flush_plot <- function() {
    if (grDevices::dev.cur() == 1L) return(invisible())
    new <- setdiff(webr::canvas_cache(), m$canvases)
    if (!length(new)) return(invisible())
    # chép sang canvas khác: transferToImageBitmap trên canvas gốc sẽ xoá hình đang vẽ
    webr::eval_js(paste0("const c = Module.webr.canvas[", as.integer(new[length(new)]), "].offscreen;",
      "const d = new OffscreenCanvas(c.width, c.height); d.getContext('2d').drawImage(c, 0, 0);",
      "const b = d.transferToImageBitmap(); Module.webr.channel.write({type:'mnha-plot',data:b},[b]);0"))
    invisible()
  }
  ask <- function(text) {
    line <- webr::eval_js(paste0("Module.webr.channel.write({type:'mnha-ask',data:", js_string(text), "});",
      "const p = Module.webr.readConsole(); const s = Module.UTF8ToString(p); Module._free(p); s"))
    sub("\n$", "", line)
  }
  answer <- function(line, env) {
    paste(utils::capture.output(tryCatch(withCallingHandlers({
      for (e in as.list(parse(text = line, keep.source = FALSE))) {
        v <- withVisible(eval(e, env))
        if (v$visible) { shown <- new.env(parent = env); shown$x <- v$value; evalq(base::print(x), shown) }
      }
    }, warning = function(w) { cat("Warning:", conditionMessage(w), "\n"); invokeRestart("muffleWarning") },
       message = function(w) { cat(conditionMessage(w)); invokeRestart("muffleMessage") }),
      error = function(e) cat("Error:", conditionMessage(e), "\n"))), collapse = "\n")
  }
  # chuỗi lời gọi của người dùng: bỏ phần khung chạy code ở đầu và phần gỡ lỗi ở cuối
  user_calls <- function(calls) {
    start <- which(vapply(calls, identical, TRUE, quote(eval(ex[[i]], globalenv()))))
    if (length(start)) calls <- calls[-seq_len(max(start))]
    own <- vapply(calls, function(k) deparse(k[[1]])[1] %in% c("pause", "browser", ".mnha$step", ".mnha$enter", "m$step", "m$enter"), TRUE)
    calls <- calls[seq_len(if (any(own)) which(own)[1] - 1L else length(calls))]
    if (!length(calls)) return("top level")
    paste0("where ", rev(seq_along(calls)), ": ", rev(vapply(calls, function(k) deparse(k, nlines = 1L)[1], "")), collapse = "\n")
  }
  pause <- function(head, env) {
    if (!m$can_ask) {
      if (!isTRUE(m$told)) message("This browser cannot pause R, so browser()/debug() is ignored. Reload the page or update your browser.")
      m$told <- TRUE
      return(invisible())
    }
    text <- c(if (nzchar(m$current)) paste0("debug: ", m$current), head)
    repeat {
      try(flush_out(), silent = TRUE)
      try(flush_plot(), silent = TRUE)
      line <- trimws(ask(paste(text, collapse = "\n")))
      text <- character()
      if (line %in% c("", "n", "s")) return(assign(".mnha_stepping", TRUE, env))
      if (line %in% c("c", "cont", "f")) return(assign(".mnha_stepping", FALSE, env))
      if (line == "Q") invokeRestart("mnha_quit")
      text <- if (line == "help") "n: next · c: continue · Q: quit · where: show call stack · type a name or expression to inspect it"
              else if (line == "where") user_calls(as.list(sys.calls()))
              else answer(line, env)
    }
  }
  m$step <- function(expr, env) {
    if (isTRUE(get0(".mnha_stepping", env, inherits = FALSE)))
      pause(paste0("debug at: ", paste(deparse(expr), collapse = "\n")), env)
    invisible()
  }
  m$enter <- function(env, call) {
    assign(".mnha_stepping", FALSE, env)
    pause(paste0("debugging in: ", paste(deparse(call, nlines = 1L), collapse = "")), env)
  }
  step_call <- function(expr) as.call(list(quote(.mnha$step), call("quote", expr), quote(environment())))
  # Chèn điểm dừng để lệnh n đi từng câu như R, kể cả trong thân for / while / repeat / if.
  # on = TRUE: mọi câu trong khối đều dừng được; FALSE: chỉ các câu sau chỗ gọi browser()
  is_browser <- function(s) is.call(s) && identical(s[[1]], as.name("browser"))
  has_browser <- function(e) {
    if (!is.call(e) || identical(e[[1]], as.name("function"))) return(FALSE)
    if (is_browser(e)) return(TRUE)
    for (i in seq_along(e)) if (is.call(e[[i]]) && has_browser(e[[i]])) return(TRUE)
    FALSE
  }
  step_block <- function(e, on) {
    if (!on && !has_browser(e)) return(instrument_in(e, FALSE))
    if (!is.call(e) || !identical(e[[1]], as.name("{"))) e <- call("{", e)
    instrument_in(e, on)
  }
  instrument_in <- function(e, on) {
    if (!is.call(e)) return(e)
    head <- if (is.name(e[[1]])) as.character(e[[1]]) else ""
    if (head == "function") {
      if (has_browser(e[[3]])) e[[3]] <- step_block(e[[3]], FALSE)
      return(e)
    }
    if (head == "{") {
      out <- list(e[[1]])
      for (s in as.list(e)[-1L]) {
        if (on && !is_browser(s)) out <- c(out, list(step_call(s)))
        out <- c(out, list(instrument_in(s, on)))
        if (has_browser(s)) on <- TRUE
      }
      new <- as.call(out)
      attributes(new) <- attributes(e)
      return(new)
    }
    body_at <- switch(head, "for" = 4L, "while" = 3L, "repeat" = 2L, "if" = seq_along(e)[-(1:2)], integer())
    for (i in seq_along(e)) if (is.call(e[[i]]))
      e[[i]] <- if (i %in% body_at) step_block(e[[i]], on || (head != "if" && has_browser(e[[i]]))) else instrument_in(e[[i]], FALSE)
    e
  }
  debugged <- new.env()   # tên hàm -> list(hàm gốc, môi trường chứa)
  instrument <- function(fun, name, once) {
    b <- body(fun)
    if (!is.call(b) || !identical(b[[1]], as.name("{"))) b <- call("{", b)
    out <- list(as.name("{"))
    if (once) out <- c(out, call("undebug", as.name(name)))
    out <- c(out, quote(.mnha$enter(environment(), sys.call())), as.list(instrument_in(b, TRUE))[-1L])
    new <- fun
    body(new) <- as.call(out)
    attributes(new) <- attributes(fun)   # giữ srcref để in hàm vẫn ra mã gốc
    new
  }
  set_debug <- function(fun, name, once, from) {
    where_is <- from
    while (!identical(where_is, emptyenv()) && !exists(name, where_is, inherits = FALSE)) where_is <- parent.env(where_is)
    if (!identical(where_is, globalenv()) && !identical(where_is, from))
      return(message("only user-defined functions can be debugged in the browser"))
    if (is.primitive(fun) || !is.null(debugged[[name]])) return(invisible())
    debugged[[name]] <- list(fun = fun, env = where_is)
    assign(name, instrument(fun, name, once), where_is)
    invisible()
  }

  # list lồng quá sâu làm sập cả tab khi in: đo độ sâu trước (không đệ quy)
  too_deep <- function(x, limit = 100L) {
    if (!is.list(x)) return(FALSE)
    level <- list(x)
    seen <- 0L
    for (d in seq_len(limit)) {
      level <- unlist(lapply(level, function(v) Filter(is.list, unclass(v))), recursive = FALSE, use.names = FALSE)
      seen <- seen + length(level)
      if (!length(level) || seen > 100000L) return(FALSE)
    }
    TRUE
  }
  deep_note <- function(x) {
    cat("List is nested more than 100 levels deep; showing the first 3 levels only:\n")
    utils::str(x, max.level = 3, list.len = 10, give.attr = FALSE)
    invisible(x)
  }

  fix_src <- function(e) {
    if (!is.call(e)) return(e)
    for (i in seq_along(e)) if (is.call(e[[i]])) e[[i]] <- fix_src(e[[i]])
    if (identical(e[[1]], as.name("function")) && length(e) == 4L && inherits(e[[4]], "srcref")) e[[4]] <- fix_ref(e[[4]])
    e
  }

  # \002 = dòng báo lỗi (JS tô đỏ và ghi vào lịch sử): nhờ vậy message("Error rate: 5%") không bị tính là lỗi
  fail <- function(...) message("\002", gsub("\n", "\n\002", paste0(...), fixed = TRUE))
  # \003 = dòng lệnh in lại khi đang sink(): như RStudio, lệnh vẫn hiện trên Console chứ không chui vào file
  echo <- function(lines) if (sink.number() > m$depth) message("\003", paste(lines, collapse = "\n")) else cat(lines, sep = "\n")
  where <- function(call, top) {
    if (is.null(call) || identical(call, top) || grepl("^base::", deparse(call)[1])) "" else paste0("In ", deparse(call)[1], " : ")
  }
  show_warnings <- function(w) {
    n <- length(w)
    if (n == 1L) message("Warning message:\n", w[1])
    else if (n <= 10L) message("Warning messages:\n", paste0(seq_len(n), ": ", w, collapse = "\n"))
    else if (n) message("There were ", n, " warnings (use warnings() to see them)")
  }
  m$warns <- character()
  m$warn <- 0L   # webR để warn = 1 lúc thu output; RStudio mặc định 0 (gom cảnh báo, in sau lệnh)
  m$trace <- character()

  m$run <- function(code) {
    on.exit(m$keep())
    old <- options(warn = m$warn)
    on.exit({ m$warn <- getOption("warn"); options(old) }, add = TRUE)
    m$replayed <- isTRUE(m$restore())
    m$sent <- 0L
    m$canvases <- tryCatch(webr::canvas_cache(), error = function(e) integer())
    m$depth <- sink.number()   # webR tự dùng sink() để thu output: chỉ tính sink() của người dùng
    ex <- tryCatch(parse(text = code, keep.source = TRUE), error = function(e) {
      fail("Error: ", conditionMessage(e)); NULL })
    refs <- attr(ex, "srcref")
    flushed <- proc.time()[[3L]]
    withRestarts(for (i in seq_along(ex)) {
      r <- refs[[i]]
      src <- attr(r, "srcfile")$lines[r[1]:r[3]]
      n <- length(src)
      # cắt đuôi trước, rồi mới cắt đầu (khi câu lệnh chỉ có 1 dòng thì cả hai cùng trên dòng đó)
      src[n] <- by_col(src[n], 1, r[6])
      src[1] <- by_col(src[1], r[5], Inf)
      echo(paste0(c("> ", rep("+ ", n - 1L)), src))
      m$current <- paste(src, collapse = "\n")
      ex[[i]] <- instrument_in(fix_src(ex[[i]]), FALSE)
      warns <- character()
      top <- quote(eval(ex[[i]], globalenv()))
      tryCatch(withCallingHandlers({
        v <- withVisible(eval(ex[[i]], globalenv()))
        # in từ một môi trường nằm dưới globalenv để print.<lớp> người dùng viết vẫn được gọi
        if (v$visible) {
          if (too_deep(v$value)) deep_note(v$value)
          else { shown <- new.env(parent = globalenv()); shown$x <- v$value; evalq(base::print(x), shown) }
        }
      }, warning = function(w) {
        level <- getOption("warn")
        if (level >= 2) stop("(converted from warning) ", conditionMessage(w), call. = FALSE)
        text <- paste0(where(conditionCall(w), top), conditionMessage(w))
        if (level == 1) message("Warning: ", text)
        else if (level == 0 && length(warns) < 50L) warns <<- c(warns, text)
        invokeRestart("muffleWarning")
      }, error = function(e) {   # ghi lại chuỗi lời gọi cho traceback()
        calls <- as.list(sys.calls())
        start <- which(vapply(calls, identical, TRUE, top))
        if (!length(start)) return()
        calls <- calls[-seq_len(max(start))]
        end <- which(vapply(calls, function(k) identical(k[[1]], as.name(".handleSimpleError")), TRUE))
        calls <- calls[seq_len(if (length(end)) end[1] - 1L else max(length(calls) - 1L, 0L))]
        m$trace <- vapply(calls, function(k) deparse(k, nlines = 1L)[1], "")
      }),
      error = function(e) {
        cl <- conditionCall(e)
        # lỗi ở ngay câu lệnh gõ vào thì RStudio chỉ ghi "Error:", không lộ lời gọi eval() nội bộ
        if (identical(cl, top) || (!is.null(cl) && grepl("^base::", deparse(cl)[1]))) cl <- NULL
        fail("Error", if (!is.null(cl)) paste0(" in ", deparse(cl)[1], " "), ": ", conditionMessage(e))
      })
      if (length(warns)) { m$warns <- warns; show_warnings(warns) }
      # như RStudio: chạy tới đâu hiện tới đó (cách nhau ít nhất 0,25 s để không làm chậm vòng chạy)
      if (i < length(ex) && proc.time()[[3L]] - flushed > 0.25) {
        try(flush_out(), silent = TRUE)
        try(flush_plot(), silent = TRUE)
        flushed <- proc.time()[[3L]]
      }
    }, mnha_quit = function() cat("Debugging stopped (Q).\n"))
    if (sink.number() > m$depth) message("Output is being diverted by sink() and will not appear in the Console. Type sink() to restore it.")
    invisible()
  }

  # Tên gói cần cài: đọc cây cú pháp nên chữ trong chuỗi / chú thích không bị nhầm là gói
  m$pkgs <- function(code) {
    found <- character()
    walk <- function(e) {
      if (!is.call(e) && !is.expression(e)) return(invisible())
      if (is.call(e)) {
        f <- paste(deparse(e[[1]]), collapse = "")
        if (f %in% c("::", ":::")) found <<- c(found, as.character(e[[2]]))
        if (f %in% c("library", "require", "requireNamespace", "loadNamespace") && length(e) > 1 &&
            !any(c("help", "character.only") %in% names(e))) {
          a <- e[[2]]
          if (is.symbol(a) || is.character(a)) found <<- c(found, as.character(a)[1])
        }
      }
      for (i in seq_along(e)) if (!identical(e[[i]], quote(expr = ))) walk(e[[i]])
    }
    walk(tryCatch(parse(text = code, keep.source = FALSE), error = function(e) NULL))
    unique(found[grepl("^[A-Za-z][A-Za-z0-9.]*$", found)])
  }

  # Ctrl+Enter: các dòng của câu lệnh cấp cao nhất chứa dòng con trỏ (cả khối { } / hàm), như RStudio
  m$block <- function(code, line) {
    lines <- strsplit(paste0(code, "\n"), "\n", fixed = TRUE)[[1]]
    ex <- tryCatch(parse(text = lines, keep.source = TRUE), error = function(e) NULL)
    if (!is.null(ex)) {
      refs <- attr(ex, "srcref")
      from <- vapply(refs, function(r) r[1], 1L)
      to <- vapply(refs, function(r) r[3], 1L)
      i <- which(to >= line)[1]
      if (is.na(i)) return(as.integer(c(line, line)))
      a <- i
      b <- i
      while (a > 1L && to[a - 1L] >= from[a]) a <- a - 1L   # nhiều câu chung một dòng
      while (b < length(to) && from[b + 1L] <= to[b]) b <- b + 1L
      return(as.integer(c(from[a], to[b])))
    }
    # file còn lỗi cú pháp ở đâu đó: cắt dần từ đầu thành từng câu hoàn chỉnh
    start <- 1L
    for (k in seq_along(lines)) {
      got <- tryCatch(length(parse(text = lines[start:k], keep.source = FALSE)), error = function(e)
        if (grepl("unexpected end of input|unexpected INCOMPLETE", conditionMessage(e))) NA_integer_ else -1L)
      if (is.na(got)) next
      if (k >= line && got != 0L) return(as.integer(c(start, k)))
      start <- k + 1L
    }
    as.integer(c(min(start, line), length(lines)))
  }

  # JS gọi qua hai hàm này (không viết mã R trong JS: biến người dùng đặt trùng tên sẽ chen vào)
  m$stdin <- function(txt) { m$told <- FALSE; m$empty <- 0L; m$input <- strsplit(txt, "\n")[[1]] }
  # vòng lặp kiểu repeat { x <- readline(); if (x == "q") break } khi hết dữ liệu sẽ chạy mãi và treo trang
  starve <- function() {
    m$empty <- m$empty + 1L
    if (m$empty > 100L) stop("stopped: the program keeps asking for input but the readline() input box is empty. Add values there and run again.", call. = FALSE)
  }
  m$forget <- function() m$plot <- m$par <- NULL

  # Tab Environment
  m$env <- function() {
    vapply(ls(globalenv()), function(n) {
      x <- get(n, globalenv())
      d <- if (is.data.frame(x)) sprintf("%d obs. of %d variables", nrow(x), ncol(x))
           else tryCatch(trimws(utils::capture.output(utils::str(x, max.level = 0, vec.len = 3))[1]), error = function(e) class(x)[1])
      paste(n, d, sep = "\t")
    }, "")
  }

  tools_env <- new.env()
  tools_env$View <- function(x, title = deparse(substitute(x))[1]) {
    df <- if (is.data.frame(x) || !(is.list(x) || is.function(x))) tryCatch(utils::head(as.data.frame(x), 1000), error = function(e) NULL)
    if (is.null(df)) {   # list, hàm, mô hình... không phải bảng → hiện cấu trúc
      body <- utils::capture.output(if (is.function(x)) print(x) else utils::str(x, max.level = 2, list.len = 100))
      out("help", c(paste("View:", title), "", body))
      return(invisible())
    }
    esc <- function(s) gsub("<", "&lt;", gsub("&", "&amp;", as.character(s), fixed = TRUE), fixed = TRUE)
    cells <- cbind(rownames(df), as.matrix(format(df)))
    row <- function(v, t) paste0("<tr>", paste0("<", t, ">", esc(v), "</", t, ">", collapse = ""), "</tr>")
    out("table", c("<table>", row(c("", names(df)), "th"), apply(cells, 1, row, t = "td"), "</table>"))
    invisible()
  }
  m$input <- character()
  m$empty <- 0L
  tools_env$readline <- function(prompt = "") {
    if (!length(m$input)) { starve(); if (m$empty > 1L) return(""); cat(prompt, "\n"); message("No input left: add values to the readline() input box, one per line."); return("") }
    v <- m$input[1]; m$input <- m$input[-1]
    cat(prompt, v, "\n", sep = "")
    v
  }
  # scan() / readLines() đọc bàn phím cũng lấy từ ô dữ liệu
  take <- function(n) {
    if (!length(m$input)) starve()
    k <- if (n < 0) length(m$input) else min(n, length(m$input))
    v <- m$input[seq_len(k)]
    m$input <- m$input[seq_along(m$input) > k]
    v
  }
  tools_env$readLines <- function(con, n = -1L, ...) {
    if (missing(con) || identical(con, "stdin") || (inherits(con, "connection") && summary(con)$description == "stdin"))
      return(take(n))
    base::readLines(con, n, ...)
  }
  tools_env$scan <- function(file = "", what = double(), nmax = -1, n = -1, sep = "", ..., quiet = FALSE) {
    keyboard <- identical(file, "") || identical(file, "stdin") ||
      (inherits(file, "connection") && summary(file)$description == "stdin")
    if (!keyboard || "text" %in% ...names()) {
      cl <- match.call()
      cl[[1]] <- quote(base::scan)
      return(eval(cl, parent.frame()))
    }
    limit <- if (n > 0) n else if (nmax > 0 && !is.list(what)) nmax else Inf
    got <- character()
    count <- 0
    while (count < limit && length(m$input)) {
      line <- take(1)
      if (!nzchar(trimws(line))) break   # dòng trống = kết thúc nhập, như R
      cat(line, "\n", sep = "")
      got <- c(got, line)
      count <- count + length(base::scan(text = line, what = "", sep = sep, quiet = TRUE))
    }
    args <- list(text = paste(got, collapse = "\n"), what = what, sep = sep, ..., quiet = quiet)
    if (nmax > 0) args$nmax <- nmax
    if (n > 0) args$n <- n
    do.call(base::scan, args)
  }
  # script chép từ máy tính thường có setwd("D:/...") và file.choose()
  tools_env$setwd <- function(dir) {
    if (!dir.exists(dir) && grepl("^([A-Za-z]:|~|/Users/|/home/(?!web_user))", dir, perl = TRUE)) {
      message("setwd(\"", dir, "\") ignored: local folders are not available in the browser. Upload files in the Files tab and read them by name.")
      return(invisible(getwd()))
    }
    base::setwd(dir)
  }
  tools_env$file.choose <- function(new = FALSE) {
    data <- list.files(pattern = "\\.(csv|txt)$", ignore.case = TRUE)
    if (length(data) == 1) { message("file.choose(): using ", data); return(data) }
    stop(if (length(data)) paste0("file dialogs are not available, specify the file name: ", paste(data, collapse = ", "))
         else "no data files yet: upload one in the Files tab and specify its name")
  }
  tools_env$menu <- function(choices, graphics = FALSE, title = NULL) {
    if (!is.null(title)) cat(title, "\n")
    cat("", paste0(seq_along(choices), ": ", choices), "", sep = "\n")
    v <- if (length(m$input)) take(1) else ""
    cat("Selection:", v, "\n")
    k <- suppressWarnings(as.integer(v))
    if (is.na(k) || k < 0 || k > length(choices)) { message("Enter the item number in the readline() input box."); return(0L) }
    k
  }
  tools_env$q <- tools_env$quit <- function(...) message("q() / quit() is disabled in the browser. Reload the page to start a new session.")
  # dùng chỉ mục trợ giúp của R (nhanh hơn nhiều so với nạp toàn bộ Rd_db của từng gói)
  show_help <- function(topic, pkg = NULL) {
    find <- function(p) tryCatch(as.character(utils::help((topic), package = (p))), error = function(e) character())
    own <- function(v) v[basename(v) != "reexports"]
    all <- find(pkg)
    hit <- own(all)
    # gói chỉ "xuất lại" hàm của gói khác (vd plotly::filter) → tìm trang gốc
    if (!length(hit) && is.null(pkg)) hit <- own(find(loadedNamespaces()))
    if (!length(hit)) hit <- all
    if (!length(hit)) return(message("No documentation for '", topic, "'"))
    pk <- basename(dirname(dirname(hit)))
    txt <- utils::capture.output(tools::Rd2txt(utils:::.getHelpFile(hit[1]), options = list(underline_titles = FALSE)))
    if (length(hit) > 1) txt <- c(paste0("Showing ", pk[1], "::", topic, ". Also available in: ",
      paste0("?", pk[-1], "::", topic, collapse = ", ")), "", txt)
    out("help", txt)
  }
  search_help <- function(word) {
    found <- tryCatch(utils::help.search(word)$matches, error = function(e) NULL)
    found <- unique(found[, c("Package", "Name", "Title")])
    if (is.null(found) || !nrow(found)) return(message("No documentation found matching '", word, "'"))
    out("help", c(paste0("Search results for ??", word, " (", nrow(found), "), open with ?package::name"), "",
      sprintf("%s::%s\n    %s", found$Package, found$Name, gsub("\\s+", " ", found$Title))[seq_len(min(nrow(found), 50))]))
  }
  # nhận cả ?mean, ?"if", ?stats::sd
  help_of <- function(t, pkg = NULL) {
    if (is.call(t) && as.character(t[[1]])[1] %in% c("::", ":::")) { pkg <- as.character(t[[2]]); t <- t[[3]] }
    if (is.call(t)) t <- t[[1]]
    invisible(show_help(as.character(t), pkg))
  }
  tools_env$help <- function(topic, package = NULL, ...) {
    pkg <- if (!missing(package)) as.character(substitute(package))
    if (missing(topic)) {   # help(package = x): mục lục của gói
      return(invisible(tryCatch(out("help", format(base::library(help = pkg, character.only = TRUE))),
        error = function(e) message("there is no package called '", pkg, "'"))))
    }
    help_of(substitute(topic), pkg)
  }
  tools_env$`?` <- function(e1, e2) {
    t <- substitute(e1)
    if (is.call(t) && identical(t[[1]], as.name("?"))) {
      search_help(as.character(t[[2]]))
      return(invisible())
    }
    help_of(t)
  }
  # library/require của shim webR đọc thẳng tên biến (hỏng character.only, help =) nên thay bằng bản này
  need <- function(name) {
    if (!length(find.package(name, quiet = TRUE)) && requireNamespace("webr", quietly = TRUE))
      try(webr::install(name), silent = TRUE)
  }
  tools_env$library <- function(package, ..., character.only = FALSE, help) {
    # hai dạng liệt kê: R mở bằng trình xem file (web không có) → đưa sang tab Help
    if (!missing(help)) return(invisible(out("help", format(base::library(help = as.character(substitute(help)), character.only = TRUE)))))
    if (missing(package)) return(invisible(out("help", format(base::library()))))
    name <- if (character.only) package else as.character(substitute(package))
    need(name)
    base::library(name, ..., character.only = TRUE)
  }
  tools_env$require <- function(package, ..., character.only = FALSE) {
    name <- if (character.only) package else as.character(substitute(package))
    need(name)
    base::require(name, ..., character.only = TRUE)
  }
  tools_env$browser <- function(text = "", condition = NULL, expr = TRUE, skipCalls = 0L) {
    if (isTRUE(expr)) {
      from <- sys.call(-1)
      pause(paste0("Called from: ", if (is.null(from) || identical(from, quote(eval(ex[[i]], globalenv())))) "top level" else paste(deparse(from, nlines = 1L), collapse = "")), parent.frame())
    }
    invisible()
  }
  tools_env$debug <- function(fun, text = "", condition = NULL, signature = NULL)
    set_debug(fun, deparse(substitute(fun))[1], FALSE, parent.frame())
  tools_env$debugonce <- function(fun, text = "", condition = NULL, signature = NULL)
    set_debug(fun, deparse(substitute(fun))[1], TRUE, parent.frame())
  tools_env$undebug <- function(fun, signature = NULL) {
    name <- deparse(substitute(fun))[1]
    old <- debugged[[name]]
    if (!is.null(old)) { assign(name, old$fun, old$env); rm(list = name, envir = debugged) }
    invisible()
  }
  tools_env$isdebugged <- function(fun, signature = NULL) !is.null(debugged[[deparse(substitute(fun))[1]]])
  # print() gọi tường minh cũng chặn list quá sâu; còn lại chuyển nguyên cho base::print ở đúng nơi gọi
  tools_env$print <- function(x, ...) {
    if (!missing(x) && too_deep(x)) return(deep_note(x))
    at <- new.env(parent = parent.frame())
    at$x <- x
    eval(as.call(c(quote(base::print), quote(x), list(...))), at)
  }
  tools_env$warnings <- function(...) if (length(m$warns)) show_warnings(m$warns)
  tools_env$traceback <- function(...) {
    k <- length(m$trace)
    if (!k) cat("No traceback available\n") else cat(paste0(rev(seq_len(k)), ": ", rev(m$trace)), sep = "\n")
    invisible(m$trace)
  }
  # lệnh chỉ có trên Windows hay gặp trong script chép từ máy tính
  tools_env$windows <- tools_env$win.graph <- tools_env$x11 <- tools_env$X11 <- function(...) invisible()
  tools_env$shell <- tools_env$system <- function(command, ...) {
    if (identical(command, "cls") || identical(command, "clear")) { cat("\f"); return(invisible(0L)) }
    base::system(command, ...)
  }
  tools_env$shell.exec <- function(file) message("shell.exec() is not available in the browser. Created files are listed in the Files tab.")
  # lapply, sapply, vapply, Map, do.call, Filter bản gốc gọi hàm từ trong C, rất tốn ngăn xếp của trình duyệt
  # (đệ quy chỉ ~150 tầng). Riêng với HÀM BẠN TỰ VIẾT thì gọi bằng R thuần; hàm có sẵn vẫn dùng bản gốc
  own_fun <- function(f) typeof(f) == "closure" && !isNamespace(environment(f)) && !identical(environment(f), baseenv())
  loop <- function(X, FUN, ...) {
    if (!is.vector(X) || is.object(X)) X <- as.list(X)
    one <- function(i, ...) { force(i); FUN(X[[i]], ...) }   # force: hàm trả về hàm vẫn nhớ đúng phần tử
    out <- vector("list", length(X))
    for (i in seq_along(X)) { r <- one(i, ...); if (!is.null(r)) out[[i]] <- r }
    names(out) <- names(X)
    out
  }
  tools_env$lapply <- function(X, FUN, ...) {
    FUN <- match.fun(FUN)
    if (own_fun(FUN)) loop(X, FUN, ...) else base::lapply(X, FUN, ...)
  }
  tools_env$sapply <- function(X, FUN, ..., simplify = TRUE, USE.NAMES = TRUE) {
    FUN <- match.fun(FUN)
    if (!own_fun(FUN)) return(base::sapply(X, FUN, ..., simplify = simplify, USE.NAMES = USE.NAMES))
    out <- loop(X, FUN, ...)
    if (USE.NAMES && is.character(X) && is.null(names(out))) names(out) <- X
    if (!isFALSE(simplify) && length(out)) simplify2array(out, higher = (simplify == "array")) else out
  }
  tools_env$vapply <- function(X, FUN, FUN.VALUE, ..., USE.NAMES = TRUE) {
    FUN <- match.fun(FUN)
    if (!own_fun(FUN)) return(base::vapply(X, FUN, FUN.VALUE, ..., USE.NAMES = USE.NAMES))
    out <- loop(X, FUN, ...)
    if (USE.NAMES && is.character(X) && is.null(names(out))) names(out) <- X
    base::vapply(out, function(v) v, FUN.VALUE, USE.NAMES = USE.NAMES)   # kiểm tra kiểu như bản gốc
  }
  tools_env$Map <- function(f, ...) {
    f <- match.fun(f)
    if (!own_fun(f) || ...length() != 1L) return(base::Map(f, ...))
    X <- ..1
    out <- loop(X, f)
    if (is.null(names(out)) && is.character(X)) names(out) <- X
    out
  }
  tools_env$do.call <- function(what, args, quote = FALSE, envir = parent.frame()) {
    f <- if (is.function(what)) what else get(what, mode = "function", envir = envir)
    n <- length(args)
    if (own_fun(f) && is.list(args) && !is.object(args) && is.null(names(args)) && n <= 4L && !quote &&
        !any(base::vapply(args, is.language, TRUE))) {
      return(switch(n + 1L, f(), f(args[[1L]]), f(args[[1L]], args[[2L]]),
                    f(args[[1L]], args[[2L]], args[[3L]]), f(args[[1L]], args[[2L]], args[[3L]], args[[4L]])))
    }
    base::do.call(what, args, quote = quote, envir = envir)
  }
  tools_env$Filter <- function(f, x) {
    f <- match.fun(f)
    if (!own_fun(f)) return(base::Filter(f, x))
    ind <- as.logical(unlist(loop(x, f)))
    x[which(ind)]
  }
  # biên dịch sẵn: để R tự biên dịch giữa lúc đang đệ quy sâu thì tràn ngăn xếp
  own_fun <- compiler::cmpfun(own_fun)
  loop <- compiler::cmpfun(loop)
  for (n in c("lapply", "sapply", "vapply", "Map", "do.call", "Filter")) tools_env[[n]] <- compiler::cmpfun(tools_env[[n]])
  rm(n)

  # ---- Giữ biến khi phải khởi động lại R ----
  # Sau mỗi lần chạy, lưu globalenv ra file; quá lớn (> 30 MB) thì thôi để không làm chậm
  m$snapshot <- function(path) {
    unlink(path)
    # .mnha* là biến nội bộ: khôi phục nhầm bản cũ sẽ đè lên bản đang chạy
    names <- base::grep("^\\.mnha", ls(globalenv(), all.names = TRUE), value = TRUE, invert = TRUE)
    vals <- mget(names, globalenv())
    for (k in base::intersect(names, ls(debugged))) vals[[k]] <- debugged[[k]]$fun   # lưu bản chưa gắn gỡ lỗi
    if (sum(base::vapply(vals, function(v) as.numeric(utils::object.size(v)), 0)) > 3e7) return(FALSE)
    state <- list(vals = vals, pkgs = .packages())
    !inherits(try(saveRDS(state, path, compress = FALSE), silent = TRUE), "try-error")
  }
  m$recover <- function(path) {
    state <- readRDS(path)
    for (p in rev(base::setdiff(state$pkgs, .packages()))) try(suppressMessages(base::library(p, character.only = TRUE)), silent = TRUE)
    list2env(state$vals, envir = globalenv())
    TRUE
  }

  assign(".mnha", m, envir = tools_env)
  if (requireNamespace("webr", quietly = TRUE)) webr::shim_install()
  attach(tools_env, name = "mnha:tools", warn.conflicts = FALSE)

  # plotly / ggplotly → tab Viewer
  setHook(packageEvent("plotly", "onLoad"), function(...) {
    registerS3method("print", "plotly", function(x, ...) {
      b <- plotly::plotly_build(x)$x
      out("plotly", utils::getFromNamespace("to_JSON", "plotly")(b[c("data", "layout")]))
      invisible(x)
    }, envir = asNamespace("base"))
  })
}, envir = new.env(parent = baseenv()))
