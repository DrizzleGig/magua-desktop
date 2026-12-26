// Isolated AppKit comparison for hosted runners. No UI synthesis or author data.
#import <Cocoa/Cocoa.h>
#import <CoreGraphics/CoreGraphics.h>
#import <Metal/Metal.h>

static void drain(double seconds) {
    NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:seconds];
    do {
        NSEvent *event = [NSApp nextEventMatchingMask:NSEventMaskAny untilDate:deadline inMode:NSDefaultRunLoopMode dequeue:YES];
        if (event) [NSApp sendEvent:event];
        [NSApp updateWindows];
    } while (deadline.timeIntervalSinceNow > 0);
}

static BOOL compare(NSString *tag, BOOL alternate) {
    CGDirectDisplayID display = CGMainDisplayID();
    NSDictionary *state = CFBridgingRelease(CGSessionCopyCurrentDictionary());
    NSLog(@"DISPLAY %@ active=%d sleep=%d metal=%d console=%@ locked=%@ reduced=%d", tag,
          CGDisplayIsActive(display), CGDisplayIsAsleep(display), MTLCreateSystemDefaultDevice()!=nil,
          state[@"kCGSSessionOnConsoleKey"],state[@"CGSSessionScreenIsLocked"],
          NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion);
    NSWindow *window = [[NSWindow alloc] initWithContentRect:NSMakeRect(60,60,540,380)
        styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskClosable|NSWindowStyleMaskMiniaturizable|NSWindowStyleMaskResizable
        backing:NSBackingStoreBuffered defer:NO];
    window.releasedWhenClosed = NO;
    if (alternate) {
        window.animationBehavior = NSWindowAnimationBehaviorNone;
        window.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces;
    }
    [window setTitle:@"Window probe"];
    __block BOOL down=NO, up=NO;
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    id didDown = [center addObserverForName:NSWindowDidMiniaturizeNotification object:window queue:nil
        usingBlock:^(NSNotification *note) { down=YES; }];
    id didUp = [center addObserverForName:NSWindowDidDeminiaturizeNotification object:window queue:nil
        usingBlock:^(NSNotification *note) { up=YES; }];
    [NSApp activateIgnoringOtherApps:YES];
    [window makeKeyAndOrderFront:nil];
    drain(1.0);
    NSLog(@"SHOW %@ active=%d key=%d visible=%d",tag,NSApp.isActive,window.isKeyWindow,window.isVisible);
    if (alternate) [window performMiniaturize:nil]; else [window miniaturize:nil];
    for(int i=0;i<40&&!down;i++) drain(0.1);
    BOOL minimized = down && window.isMiniaturized;
    NSLog(@"DOWN %@ event=%d minimized=%d visible=%d focused=%d",tag,down,window.isMiniaturized,window.isVisible,window.isKeyWindow);
    [window deminiaturize:nil];
    for(int i=0;i<40&&!(up&&window.isVisible);i++) drain(0.1);
    BOOL pass=minimized&&up&&!window.isMiniaturized&&window.isVisible;
    NSLog(@"UP %@ event=%d minimized=%d visible=%d both=%d",tag,up,window.isMiniaturized,window.isVisible,pass);
    [center removeObserver:didDown];
    [center removeObserver:didUp];
    [window close];
    return pass;
}

int main(int argc, const char **argv) {
    @autoreleasepool {
        NSApplication *app = NSApplication.sharedApplication;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        [app finishLaunching];
        BOOL ok=compare(@"standard",NO);
        if (!ok) {
            compare(@"button",YES);
            [app setActivationPolicy:NSApplicationActivationPolicyAccessory];
            drain(1.0);
            compare(@"accessory",NO);
        }
        return ok?0:3;
    }
}
