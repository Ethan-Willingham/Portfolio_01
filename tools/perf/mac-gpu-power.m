// GPU power, clock, memory traffic and GPU time per process on Apple silicon,
// one JSON line per interval, without sudo. A single draw that floods the GPU
// (a full-screen blur for a small sprite, a 16-tap filter) barely shows in
// pass timings or call counts, but doubles the watts while it lasts.
//   clang -fobjc-arc -framework Foundation -framework IOKit -o /tmp/gpu-power tools/perf/mac-gpu-power.m
//   /tmp/gpu-power 100 > power.jsonl     (interval in ms, stop with Ctrl-C)
// Reads the private IOReport library, so a macOS update may break it.
#import <Foundation/Foundation.h>
#import <IOKit/IOKitLib.h>
#include <dlfcn.h>
#include <sys/time.h>

typedef CFMutableDictionaryRef (*CopyFn)(CFStringRef, CFStringRef, uint64_t, uint64_t, uint64_t);
typedef void (*MergeFn)(CFMutableDictionaryRef, CFMutableDictionaryRef, CFTypeRef);
typedef void *(*SubscribeFn)(void *, CFMutableDictionaryRef, CFMutableDictionaryRef *, uint64_t, CFTypeRef);
typedef CFDictionaryRef (*SampleFn)(void *, CFMutableDictionaryRef, CFTypeRef);
typedef CFDictionaryRef (*DeltaFn)(CFDictionaryRef, CFDictionaryRef, CFTypeRef);
typedef int (*CountFn)(CFDictionaryRef);
typedef CFStringRef (*StateFn)(CFDictionaryRef, int);
typedef int64_t (*NumberFn)(CFDictionaryRef, int);
typedef CFStringRef (*TextFn)(CFDictionaryRef);

// Clock of each GPU step on an M1 Pro. Other chips list theirs under
// voltage-states9 in `ioreg -r -n pmgr`.
static const double MHZ[] = { 0, 389, 486, 648, 778, 972, 1296 };

static NSMutableDictionary *processTimes(void) {
  NSMutableDictionary *out = [NSMutableDictionary new];
  io_iterator_t services, children;
  if (IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("IOAccelerator"), &services)) return out;
  for (io_object_t s; (s = IOIteratorNext(services)); IOObjectRelease(s)) {
    if (IORegistryEntryGetChildIterator(s, kIOServicePlane, &children)) continue;
    for (io_object_t c; (c = IOIteratorNext(children)); IOObjectRelease(c)) {
      NSString *who = CFBridgingRelease(IORegistryEntryCreateCFProperty(c, CFSTR("IOUserClientCreator"), NULL, 0));
      NSArray *use = CFBridgingRelease(IORegistryEntryCreateCFProperty(c, CFSTR("AppUsage"), NULL, 0));
      if (!who || ![use isKindOfClass:[NSArray class]]) continue;
      double ns = [out[who] doubleValue] * 1e6;
      for (NSDictionary *d in use) ns += [d[@"accumulatedGPUTime"] doubleValue];
      out[who] = @(ns / 1e6);
    }
    IOObjectRelease(children);
  }
  IOObjectRelease(services);
  return out;
}

int main(int argc, char **argv) {
  @autoreleasepool {
    int ms = argc > 1 ? atoi(argv[1]) : 100;
    void *lib = dlopen("/usr/lib/libIOReport.dylib", RTLD_NOW);
    if (!lib) { fprintf(stderr, "IOReport is not available\n"); return 1; }
    CopyFn copy = dlsym(lib, "IOReportCopyChannelsInGroup");
    MergeFn merge = dlsym(lib, "IOReportMergeChannels");
    SubscribeFn subscribe = dlsym(lib, "IOReportCreateSubscription");
    SampleFn sample = dlsym(lib, "IOReportCreateSamples");
    DeltaFn delta = dlsym(lib, "IOReportCreateSamplesDelta");
    CountFn states = dlsym(lib, "IOReportStateGetCount");
    StateFn stateName = dlsym(lib, "IOReportStateGetNameForIndex");
    NumberFn residency = dlsym(lib, "IOReportStateGetResidency"), value = dlsym(lib, "IOReportSimpleGetIntegerValue");
    TextFn name = dlsym(lib, "IOReportChannelGetChannelName");
    CFMutableDictionaryRef want = copy(CFSTR("GPU Stats"), CFSTR("GPU Performance States"), 0, 0, 0), got = NULL;
    merge(want, copy(CFSTR("AMC Stats"), CFSTR("Perf Counters"), 0, 0, 0), NULL);
    merge(want, copy(CFSTR("Energy Model"), NULL, 0, 0, 0), NULL);
    void *sub = subscribe(NULL, want, &got, 0, NULL);
    CFDictionaryRef before = sample(sub, got, NULL);
    NSDictionary *timesBefore = processTimes();
    setvbuf(stdout, NULL, _IOLBF, 0);
    for (;;) @autoreleasepool {
      usleep(ms * 1000);
      CFDictionaryRef after = sample(sub, got, NULL), change = delta(before, after, NULL);
      NSDictionary *times = processTimes();
      struct timeval t; gettimeofday(&t, NULL);
      NSMutableDictionary *line = [@{ @"t": @(t.tv_sec + t.tv_usec / 1e6) } mutableCopy], *busy = [NSMutableDictionary new];
      for (NSDictionary *item in ((__bridge NSDictionary *)change)[@"IOReportChannels"]) {
        CFDictionaryRef c = (__bridge CFDictionaryRef)item;
        NSString *n = (__bridge NSString *)name(c);
        if ([n isEqualToString:@"GPUPH"]) {
          double active = 0, sum = 0;
          for (int k = 0; k < states(c); k++) {
            NSString *step = (__bridge NSString *)stateName(c, k);
            int p = [step hasPrefix:@"P"] ? [step substringFromIndex:1].intValue : 0;
            if (p) { active += residency(c, k); sum += residency(c, k) * MHZ[MIN(p, 6)]; }
          }
          line[@"mhz"] = @(active ? round(sum / active) : 0);
        } else if ([n isEqualToString:@"GPU Energy"]) line[@"watts"] = @(value(c, 0) / 1e6 / ms);
        else if ([n isEqualToString:@"GFX DCS RD"]) line[@"readGBs"] = @(value(c, 0) / 1e6 / ms);
        else if ([n isEqualToString:@"GFX DCS WR"]) line[@"writeGBs"] = @(value(c, 0) / 1e6 / ms);
      }
      for (NSString *who in times) {
        double used = [times[who] doubleValue] - [timesBefore[who] doubleValue];
        if (used > 0.3 && timesBefore[who]) busy[who] = @(round(used * 10) / 10);
      }
      line[@"gpuMs"] = busy;
      NSData *json = [NSJSONSerialization dataWithJSONObject:line options:NSJSONWritingSortedKeys error:nil];
      puts([[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding].UTF8String);
      CFRelease(before); CFRelease(change); before = after; timesBefore = times;
    }
  }
}
