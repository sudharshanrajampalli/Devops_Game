/* Java diagnosis commands: jps, jstack, jcmd and jmap. A Java process is a proc whose cmd starts
   with "java"; its "app" field picks what the dump shows: ok, deadlock, pool, cpu or leak. */
(function (g) {
  'use strict';
  var Shell = g.Shell;

  function thread(name, state, frames, note) {
    return '"' + name + '" #' + (10 + name.length) + ' prio=5\n   java.lang.Thread.State: ' + state + '\n' +
      frames.map(function (f) { return '\tat ' + f + '\n'; }).join('') + (note ? '\t- ' + note + '\n' : '');
  }
  var IDLE = thread('http-worker-1', 'WAITING (parking)', ['jdk.internal.misc.Unsafe.park', 'java.util.concurrent.LinkedBlockingQueue.take']);
  var DUMPS = {
    ok: [IDLE, thread('main', 'TIMED_WAITING (sleeping)', ['java.lang.Thread.sleep', 'kite.Shop.main(Shop.java:20)'])],
    deadlock: [thread('order-writer', 'BLOCKED (on object monitor)', ['kite.Stock.reserve(Stock.java:41)'], 'waiting to lock <0x01> (a kite.Stock)'),
      thread('stock-sync', 'BLOCKED (on object monitor)', ['kite.Order.save(Order.java:77)'], 'waiting to lock <0x02> (a kite.Order)'),
      'Found one Java-level deadlock:\n"order-writer" waits for a lock held by "stock-sync",\n"stock-sync" waits for a lock held by "order-writer".\n\nFound 1 deadlock.'],
    pool: [1, 2, 3, 4, 5, 6].map(function (i) { return thread('http-worker-' + i, 'BLOCKED (on object monitor)', ['kite.db.ConnectionPool.borrow(ConnectionPool.java:58)'], 'waiting to lock <0x09> (a kite.db.ConnectionPool)'); }),
    cpu: [IDLE, thread('report-builder', 'RUNNABLE', ['java.util.regex.Pattern$Loop.match', 'kite.Report.parse(Report.java:112)'])],
    leak: [IDLE]
  };
  var HISTO = {
    normal: [['[B', 41000, 5200000], ['java.lang.String', 38000, 912000], ['java.util.HashMap$Node', 9000, 288000]],
    leak: [['kite.SessionCache$Entry', 2400000, 614000000], ['[B', 2500000, 402000000], ['java.lang.String', 900000, 21600000]]
  };
  function histogram(p) {
    return ' num     #instances         #bytes  class name\n' + HISTO[p.app === 'leak' ? 'leak' : 'normal'].map(function (r, i) {
      return '   ' + (i + 1) + ':  ' + r[1] + '  ' + r[2] + '  ' + r[0];
    }).join('\n');
  }
  function dump(p) { return 'Full thread dump OpenJDK 64-Bit Server VM (process ' + p.pid + '):\n\n' + (DUMPS[p.app] || DUMPS.ok).join('\n'); }
  function javas(sim) { return sim.procs.filter(function (p) { return /^java\b/.test(p.cmd); }); }
  function find(sim, id, io) {
    var p = javas(sim).filter(function (x) { return String(x.pid) === id; })[0];
    if (!p) io.err((id || '?') + ': No such Java process. Run jps -l to list them.');
    return p;
  }
  function heap(sim, p, file, io) {
    if (sim.exists(file)) return io.err('File exists: ' + file);
    sim.write(file, 'JAVA PROFILE 1.0.2 heap of ' + p.pid + '\n' + histogram(p) + '\n');
    sim.seen.heap = true;
    io.say('Heap dump file created: ' + file);
  }

  Shell.add('jps', function (args, o, io) {
    io.say(javas(this).map(function (p) { return p.pid + ' ' + (/-l/.test(args.join(' ')) ? p.cmd.split(' ').pop() : 'Jar'); }).join('\n'));
  }, { raw: true, usage: 'jps -l' });
  Shell.add('jstack', function (args, o, io) {
    var p = find(this, args.filter(function (a) { return a[0] !== '-'; })[0], io);
    if (p) { this.seen.tdump = true; io.say(dump(p)); }
  }, { raw: true, usage: 'jstack PID' });
  Shell.add('jmap', function (args, o, io) {
    var p = find(this, args[args.length - 1], io);
    if (!p) return;
    var d = /-dump:\S*file=([^,\s]+)/.exec(args.join(' '));
    if (d) return heap(this, p, d[1], io);
    if (args.indexOf('-histo') < 0 && args.indexOf('-histo:live') < 0) return io.err('usage: jmap -histo PID | jmap -dump:live,format=b,file=heap.hprof PID');
    this.seen.histo = true; io.say(histogram(p));
  }, { raw: true, usage: 'jmap -histo PID' });
  Shell.add('jcmd', function (args, o, io) {
    var p = find(this, args[0], io);
    if (!p) return;
    if (args[1] === 'Thread.print') { this.seen.tdump = true; return io.say(dump(p)); }
    if (args[1] === 'GC.class_histogram') { this.seen.histo = true; return io.say(histogram(p)); }
    if (args[1] === 'GC.heap_dump' && args[2]) return heap(this, p, args[2], io);
    io.err('usage: jcmd PID Thread.print | GC.heap_dump FILE | GC.class_histogram');
  }, { raw: true, usage: 'jcmd PID COMMAND' });
})(typeof window !== 'undefined' ? window : globalThis);
